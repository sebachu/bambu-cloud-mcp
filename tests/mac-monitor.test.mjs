import test from 'node:test'
import assert from 'node:assert/strict'
import {summary} from '../scripts/mac-monitor.mjs'

test('report projection keeps both temperatures and unknown spool levels, drops private fields',()=>{
  const s=summary({
    subtask_name:'private',ipcam:{rtsp_url:'rtsps://private'},device:{extruder:{info:[
      {id:0,temp:220*65536+202},{id:1,temp:30}
    ]}},ams:{ams:[{sn:'private',tray:[{id:'0',remain:-1},{id:'3',remain:0}]}]}
  })
  assert.deepEqual(s.extruders,[{id:0,currentC:202,targetC:220},{id:1,currentC:30,targetC:0}])
  assert.deepEqual(s.ams[0].trays.map(t=>[t.slot,t.remainingPercent]),[[1,null],[4,0]])
  assert.equal(JSON.stringify(s).includes('private'),false)
})
