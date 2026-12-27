// The Mac service exposes read-only tools, slicing/preview and confirmation-gated print submission; no raw send, upload or motion controls.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import { capturePreview, previewTarget } from "./camera-preview.js";
import { checkConnectPlate, openX2dInConnect } from "./bambu-connect.js";
import { FleetManager } from "./fleet-manager.js";
import { registerCloudTools } from "./tools/cloud.js";
import type { PrinterConfig, PrinterStatus } from "./types.js";

const text = (value: string) => ({content:[{type:"text" as const,text:value}]});
const unavailable = (value: string) => ({...text(value),isError:true});
const runProbe = promisify(execFile);
const pluginState = z.object({
  mac_network_plugin: z.object({
    present: z.boolean(),
    signature_valid: z.boolean(),
    plugin_version: z.string().regex(/^[A-Za-z0-9.+_-]{1,64}$/).optional(),
    version_probe: z.string().optional(),
  }),
});
export async function inspectMacPlugin() {
  if (process.platform !== "darwin") throw new Error("Only available on macOS.");
  const script = fileURLToPath(new URL("../scripts/mac-print-preflight.py", import.meta.url));
  const { stdout } = await runProbe("/opt/homebrew/bin/python3", ["-I", script, "--probe"], {
    encoding:"utf8", timeout:32000, maxBuffer:16000,
    env:{ HOME:homedir(), PATH:"/usr/bin:/bin" },
  });
  const parsed = pluginState.parse(JSON.parse(stdout)).mac_network_plugin;
  return { ...parsed, isolated_load: parsed.plugin_version ? "passed" : "unverified", scope:"Offline diagnostic. If returned, the version was read from the library. No network or printer contact." };
}
const allowedCloudTools = new Set(["slice_for_print","preview_plate","preflight_print","print_file"]);
const needsConnection = new Set(["preflight_print","print_file"]);
export function recentStatus(status: PrinterStatus, requestedAt: number): boolean {
  return typeof status.gcode_state === "string" && !!status._cached_at &&
    Date.parse(status._cached_at) >= requestedAt;
}

export function registerMacTools(
  server: McpServer,
  getStatus: () => Promise<PrinterStatus | null>,
  snapshot: () => Promise<Buffer | null>,
  handoff = (file:string) => openX2dInConnect(file,process.env.BAMBU_WORK_DIR ?? ""),
  probe = inspectMacPlugin,
  fleet = new FleetManager(),
  ensureConnected: () => Promise<unknown> = async () => {},
) {
  server.tool("inspect_mac_plugin","Load the installed Mac networking plug-in in an isolated offline subprocess for compatibility diagnosis. Reads only the installed library version when available. No printer commands.",{},async () => {
    try {
      const result = await probe();
      return result.isolated_load === "passed"
        ? text(JSON.stringify(result))
        : unavailable(JSON.stringify(result));
    } catch {
      return unavailable("Mac plug-in compatibility probe unavailable. No printer action was attempted.");
    }
  });
  server.tool("get_status","Request fresh X2D status. Never substitutes cached state on failure.",{},async () => {
    try {
      const s = await getStatus();
      if (!s) return unavailable("Printer status unavailable. No fresh report received.");
      return text(JSON.stringify({state:s.gcode_state,progress_percent:s.mc_percent,remaining_minutes:s.mc_remaining_time,observed_at:s._cached_at}));
    } catch {
      return unavailable("Printer status unavailable. The verified LAN connection could not be established.");
    }
  });
  server.tool("camera_snapshot","Get one direct X2D still. Capture age is unknown; never uses an old photo or SD fallback.",{source:z.literal("preview").optional()},async () => {
    const jpeg = await snapshot().catch(() => null);
    return jpeg ? {content:[{type:"text" as const,text:"X2D chamber preview. Capture age unknown. Do not use for bed clearance."},
      {type:"image" as const,data:jpeg.toString("base64"),mimeType:"image/jpeg"}]}
      : unavailable("X2D snapshot unavailable. No cached or SD-card image was used.");
  });
  server.tool("check_bambu_connect","Check a sliced X2D 3MF in the Bambu work folder and Connect installation offline. Never launches or sends.",{file:z.string()},async ({file}) => {
    try {
      const {plate,appReady} = await checkConnectPlate(file,process.env.BAMBU_WORK_DIR ?? "");
      return text(JSON.stringify({plate,appReady,scope:"Import review only. Physical setup and print safety unchecked."}));
    } catch {
      return unavailable("Choose a readable 3MF in the Bambu work folder.");
    }
  });
  server.tool("open_in_bambu_connect","Open a local, sliced single-plate X2D 3MF in Bambu Connect for human review. Does not send or start a print.",{file:z.string()},async ({file}) => {
    try {
      await handoff(file);
      return text("Requested import in Bambu Connect. Confirm it opened. Review the plate and select your printer there. No print was sent.");
    } catch (error) {
      const msg = error instanceof Error && !("code" in error) ? error.message : "Could not open the file in Bambu Connect. Check the local app and file.";
      return unavailable(msg);
    }
  });
  const registrar = new Proxy(server, {get(target,key,receiver) {
    if (key === "tool" || key === "registerTool") return (name:string,...args:unknown[]) => {
      if (!allowedCloudTools.has(name)) return;
      const handler = args[args.length - 1];
      if (needsConnection.has(name) && typeof handler === "function") {
        args[args.length - 1] = async (...callArgs: unknown[]) => {
          await ensureConnected().catch(() => undefined);
          return (handler as (...a: unknown[]) => unknown)(...callArgs);
        };
      }
      return Reflect.apply(target[key],target,[name,...args]);
    };
    return Reflect.get(target,key,receiver);
  }});
  registerCloudTools(registrar,fleet);
}

function readPrinter(): PrinterConfig {
  const target = JSON.parse(readFileSync(process.env.BAMBU_MAC_TARGET || "", "utf8"));
  const path = join(homedir(),"Library/Application Support/BambuStudio/BambuStudio.conf");
  const raw = readFileSync(path,"utf8");
  const config = JSON.parse(raw.slice(raw.indexOf("{")));
  const printer = {id:"x2d",name:"X2D",model:"X2D",host:target.host,serialNumber:target.serial,accessCode:config.access_code?.[target.serial]};
  if (!previewTarget(printer)) throw new Error("Missing or invalid X2D configuration.");
  return printer;
}

async function main() {
  if (!process.env.BAMBU_MQTT_CA || !existsSync(process.env.BAMBU_MQTT_CA)) throw new Error("A trusted printer CA is required.");
  const fleet = new FleetManager();
  let joining: Promise<unknown> | undefined;
  let printer: PrinterConfig | undefined;
  async function connection() {
    printer ??= readPrinter();
    if (!fleet.getPrinter(printer.id)?.mqtt.isConnected()) {
      joining ??= fleet.connectPrinter(printer).finally(()=>{joining=undefined;});
      await joining;
    }
    return fleet.getPrinter(printer.id);
  }
  // Print/preflight tools need the printer config even when the local MQTT link is down
  // (for example when only Bambu Cloud is reachable); fall back to the Studio config then.
  const resolveCloudPrinters = (target?: string) => {
    try {
      const live = fleet.resolvePrinters(target);
      if (live.length) return live;
    } catch { }
    const cfg = (printer ??= readPrinter());
    if (target && target !== cfg.id && target !== cfg.name) throw new Error(`Printer '${target}' not found.`);
    return [{config:cfg,mqtt:{isConnected:() => false,requestStatus:async () => undefined}}];
  };
  const cloudFleet = {
    resolvePrinters: resolveCloudPrinters,
    getPrinter: (id: string) => resolveCloudPrinters(id)[0],
  } as unknown as FleetManager;
  const server = new McpServer({name:"bambu-x2d-mac",version:"1.0.0"});
  registerMacTools(server,async () => {
    const conn = await connection();
    if (!conn?.mqtt.isConnected()) return null;
    const at = Date.now();
    const report = await conn.mqtt.requestStatus();
    return conn.mqtt.isConnected() && recentStatus(report,at) ? report : null;
  },async () => capturePreview(printer ??= readPrinter()),undefined,undefined,cloudFleet,connection);
  await server.connect(new StdioServerTransport());
  process.stdin.once("end",()=>fleet.disconnectAll());
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(() => {console.error("Could not start the Mac Bambu workflow. Check its private configuration.");process.exitCode=1;});
}
