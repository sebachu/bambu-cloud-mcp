import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { registerMacTools, recentStatus } from '../dist/mac-workflow.js';

test('Mac tool list is limited; outage returns no stale image and the next request recovers', async () => {
  const server=new McpServer({name:'test',version:'1'});
  const jpeg=Buffer.from('first-frame');
  const calls=[jpeg,null,Buffer.from('later-frame')];
  let launchCount=0, probes=0;
  registerMacTools(server,async () => null,async () => calls.shift(),
    async () => { launchCount++; },
    async () => { probes++; return {present:true,signature_valid:true,isolated_load:"passed",plugin_version:"02.09.02.50",scope:"offline"}; });
  const c=new Client({name:'test',version:'1'});
  const [client,transport]=InMemoryTransport.createLinkedPair();
  await server.connect(transport); await c.connect(client);
  try {
    assert.deepEqual((await c.listTools()).tools.map(x=>x.name).sort(),['camera_snapshot','check_bambu_connect','get_status','inspect_mac_plugin','open_in_bambu_connect','preflight_print','preview_plate','print_file','slice_for_print']);
    const probe=await c.callTool({name:'inspect_mac_plugin',arguments:{}});
    assert.equal(JSON.parse(probe.content[0].text).isolated_load,"passed");
    assert.equal(JSON.parse(probe.content[0].text).plugin_version,"02.09.02.50");
    assert.equal(probes,1);
    assert.equal(launchCount,0);
    assert.equal((await c.callTool({name:'get_status',arguments:{}})).isError,true);
    const take=()=>c.callTool({name:'camera_snapshot',arguments:{}});
    const a=await take(); assert.equal(a.content[1].data,jpeg.toString('base64'));
    const b=await take(); assert.equal(b.isError,true); assert.equal(b.content.length,1); assert.match(b.content[0].text,/unavailable/);
    const d=await take(); assert.equal(d.content[1].data,Buffer.from('later-frame').toString('base64'));
    assert.equal((await c.callTool({name:'camera_snapshot',arguments:{source:'auto'}})).isError,true);
  } finally { await c.close(); await server.close(); }
});

test('a status report must postdate the query and contain a printer state',()=>{
  const at=Date.parse('2026-12-19T00:01:00Z');
  assert.equal(recentStatus({gcode_state:'IDLE',_cached_at:'2026-12-19T00:00:50Z'},at),false);
  assert.equal(recentStatus({_cached_at:'2026-12-19T00:01:04Z'},at),false);
  assert.equal(recentStatus({gcode_state:'IDLE',_cached_at:'2026-12-19T00:01:04Z'},at),true);
});

test('print tools ensure the shared printer connection before running', async () => {
  const server=new McpServer({name:'test',version:'1'});
  let ensures=0;
  registerMacTools(server,async () => null,async () => null,undefined,
    async () => ({present:true,signature_valid:true,isolated_load:'passed',plugin_version:'02.09.02.50',scope:'offline'}),
    undefined,async () => { ensures++; });
  const c=new Client({name:'test',version:'1'});
  const [client,transport]=InMemoryTransport.createLinkedPair();
  await server.connect(transport); await c.connect(client);
  try {
    const r=await c.callTool({name:'preflight_print',arguments:{file:'/definitely/missing.3mf'}});
    assert.equal(ensures,1);
    assert.equal(r.isError,true);
  } finally { await c.close(); await server.close(); }
});
