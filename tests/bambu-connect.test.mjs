import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {connectImportUrl,openX2dInConnect} from '../dist/bambu-connect.js';

test('native Connect import contains one encoded local path and never a print command',()=>{
 const file='/work/A&B #1.gcode.3mf'; const url=new URL(connectImportUrl(file));
 assert.equal(url.protocol,'bambu-connect:'); assert.equal(url.hostname,'import-file');
 assert.deepEqual([...url.searchParams.entries()],[['path',file],['name','A&B #1'],['version','1.0.0']]);
});
test('handoff accepts an X2D sliced plate; rejects blank model, multi-plate, and escaped path',async(t)=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'connect-fixture-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const work=path.join(home,'work');const src=path.join(home,'src'); const meta=path.join(src,'Metadata');
 fs.mkdirSync(work);fs.mkdirSync(meta,{recursive:true});fs.writeFileSync(path.join(meta,'plate_1.gcode'),'; test fixture');
 const fixture=(dest,model,extra=false)=>{
   fs.writeFileSync(path.join(meta,'slice_info.config'),`<config><plate><metadata key="index" value="1"/><metadata key="printer_model_id" value="${model}"/></plate></config>`);
   if(extra)fs.writeFileSync(path.join(meta,'plate_2.gcode'),'; test fixture');
   execFileSync('/usr/bin/zip',['-q','-r',dest,'Metadata'],{cwd:src});
 };
 const good=path.join(work,'Good & test.3mf'),blank=path.join(work,'blank.3mf'),multi=path.join(work,'multi.3mf');
 fixture(good,'N6');fixture(blank,'');fixture(multi,'N6',true);
 const outside=path.join(home,'outside.3mf');fs.copyFileSync(good,outside);const escape=path.join(work,'escape.3mf');fs.symlinkSync(outside,escape);
 const launches=[];const launch=async (url)=>{launches.push(url);};
 await openX2dInConnect(good,work,launch);
 await assert.rejects(openX2dInConnect(blank,work,launch),/ambiguous X2D model ID/);
 await assert.rejects(openX2dInConnect(multi,work,launch),/one sliced plate/);
 await assert.rejects(openX2dInConnect(escape,work,launch),/Bambu work folder/);
 assert.equal(launches.length,1);
});
