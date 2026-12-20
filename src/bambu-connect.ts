import {execFile} from "node:child_process";
import {realpath,stat} from "node:fs/promises";
import {homedir} from "node:os";
import {basename,isAbsolute,join,relative,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {z} from "zod";
import {promisify} from "node:util";

const run = promisify(execFile);
export function connectImportUrl(file: string): string {
  const name = basename(file).replace(/(?:\.gcode)?\.3mf$/i,"");
  return "bambu-connect://import-file?path="+encodeURIComponent(file)+"&name="+encodeURIComponent(name)+"&version=1.0.0";
}

const app = join(homedir(),"Applications","Bambu Connect.app");
export async function checkConnectPlate(file:string,workDir:string) {
  if (!workDir || !isAbsolute(file) || !/\.3mf$/i.test(file)) throw new Error("Choose a local 3MF in the Bambu work folder.");
  const [p,root] = await Promise.all([realpath(file),realpath(workDir)]);
  const rel = relative(root,p);
  if (!rel || rel === ".." || rel.startsWith(".."+sep) || isAbsolute(rel)) throw new Error("Choose a local 3MF in the Bambu work folder.");
  const info = await stat(p);
  if (!info.isFile() || info.size === 0) throw new Error("The selected 3MF is empty or is not a regular file.");
  const script = fileURLToPath(new URL("../scripts/mac-print-preflight.py",import.meta.url));
  const {stdout} = await run("/opt/homebrew/bin/python3",["-I",script,"--plate",p],{
    timeout:30000,maxBuffer:16000,env:{HOME:homedir(),PATH:"/usr/bin:/bin"},
  });
  const plate = z.object({
    connect_candidate:z.boolean(), reason:z.string().optional(),
    plate_count:z.number().optional(), model_id:z.string().optional()
  }).parse(JSON.parse(stdout).plate);
  const appReady = await run("/usr/bin/codesign",["--verify","--strict",app],{timeout:8000})
    .then(()=>true,()=>false);
  return {path:p,plate,appReady};
}

async function launchConnect(url:string) {
  await run("/usr/bin/open",["-a",app,url],{timeout:10000});
}

export async function openX2dInConnect(file:string,workDir:string,launch=launchConnect): Promise<void> {
  const {path,plate,appReady} = await checkConnectPlate(file,workDir);
  if (!plate.connect_candidate || plate.plate_count !== 1 || plate.model_id !== "N6")
    throw new Error("Cannot import: "+(plate.reason ?? "unverified plate")+". Re-export one sliced X2D plate from Studio.");
  if (launch === launchConnect && !appReady) throw new Error("Could not verify the installed Bambu Connect app.");
  await launch(connectImportUrl(path));
}
