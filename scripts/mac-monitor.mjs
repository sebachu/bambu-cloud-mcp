// Passive MQTT only. Use Studio's selected printer without exporting credentials.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { isIPv4 } from 'node:net'
import { pathToFileURL } from 'node:url'
import mqtt from 'mqtt'

export function summary(p) {
  const camera = p.ipcam
  return {
    state: p.gcode_state, percent: p.mc_percent, minutesLeft: p.mc_remaining_time,
    layer: p.layer_num, layers: p.total_layer_num, bedC: p.bed_temper,
    extruders: p.device?.extruder?.info?.map(({id, temp}) => ({
      id, currentC: temp & 65535, targetC: temp >>> 16
    })),
    errors: p.hms?.map(({attr, code}) => ({attr, code})), printError: p.print_error,
    camera: camera && {resolution: camera.resolution, recordingSetting: camera.ipcam_record,
      sdCard: p.sdcard, rtspConfigured: /^rtsps?:\/\//i.test(camera.rtsp_url)},
    ams: p.ams?.ams?.map(a => ({
      id: a.id, tempC: a.temp, humidityPercent: a.humidity_raw,
      trays: a.tray?.map(t => ({
        slot: Number(t.id)+1, material: t.tray_type, rgba: t.tray_color,
        remainingPercent: t.remain >= 0 ? t.remain : null
      }))
    }))
  }
}

function studioHost() {
  const sockets = execFileSync('/usr/sbin/lsof',
    ['-nP','-a','-c','BambuStud','-iTCP:8883','-sTCP:ESTABLISHED','-Fn'], {encoding:'utf8'})
  const hosts = new Set([...sockets.matchAll(/->((?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)[\d.]+):8883/g)].map(m=>m[1]))
  if (hosts.size !== 1) throw Error()
  return [...hosts][0]
}

function monitor() {
  const cfg = JSON.parse(readFileSync(homedir()+'/Library/Application Support/BambuStudio/BambuStudio.conf','utf8'))
  const sn = cfg.app.user_last_selected_machine
  const host = process.argv.slice(2).find(a=>isIPv4(a)) ?? studioHost()
  if (!/^[a-z0-9]+$/i.test(sn) || !cfg.access_code?.[sn] || !isIPv4(host)) throw Error()
  const watch = process.argv.includes('--watch')
  const client = mqtt.connect({
    protocol:'mqtts', host, port:8883, reconnectPeriod:0, connectTimeout:6000,
    ca:readFileSync('/Applications/BambuStudio.app/Contents/Resources/cert/printer.cer'),
    rejectUnauthorized:true,
    checkServerIdentity:(_,cert)=>cert.subject?.CN === sn ? undefined : Error('Wrong printer'),
    username:'bblp', password:cfg.access_code[sn]
  })
  let timer, done = false
  function finish(error) {
    if (done) return
    done = true
    clearTimeout(timer)
    if (error) { console.error(error); process.exitCode=1 }
    client.end(true)
  }
  process.stdout.on('error',e=>finish(e.code==='EPIPE' ? undefined : 'Output failed.'))
  function arm() {
    clearTimeout(timer)
    timer=setTimeout(()=>finish('No fresh full printer report in 30 seconds.'),30000)
  }
  arm()
  client.on('error',()=>finish('Could not verify or connect to the selected printer.'))
  client.on('close',()=>finish('Printer disconnected.'))
  client.on('connect',()=>client.subscribe('device/'+sn+'/report',(err,grants)=>{
    if (err || grants?.[0]?.qos===128) finish('Report subscription failed.')
  }))
  client.on('message',(_,bytes,packet)=>{
    if (packet.retain || done) return
    let p
    try { p=JSON.parse(bytes).print } catch { return }
    if (!p?.gcode_state || !Array.isArray(p.ams?.ams)) return
    console.log(JSON.stringify({received:new Date().toISOString(),...summary(p)}))
    if (watch) arm()
    else finish()
  })
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try { monitor() } catch {
    console.error('Select a connected printer in Bambu Studio or supply its LAN IPv4 address.')
    process.exitCode=1
  }
}
