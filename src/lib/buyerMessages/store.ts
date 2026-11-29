/** Buyer message settings and the log of messaged orders, in the private Blob store (one file each). */
import { updateFile, type Backend } from "../comps/store";
import { readSettings, type MessageSettings, type SentLog } from "./messages";

const SETTINGS = "messages/settings.json";
const LOG = "messages/sent.json";

const parseSettings = (text: string | null): MessageSettings => readSettings(text === null ? null : JSON.parse(text));
const parseLog = (text: string | null): SentLog => {
  if (text === null) return {};
  const v = JSON.parse(text) as unknown;
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(`${LOG} is not readable.`);
  return v as SentLog;
};

export async function readMessageSettings(b: Backend): Promise<MessageSettings> {
  return parseSettings(await b.read(SETTINGS));
}

export function updateMessageSettings(b: Backend, change: (s: MessageSettings) => MessageSettings | undefined): Promise<MessageSettings> {
  return updateFile(b, SETTINGS, parseSettings, change);
}

export async function readSentLog(b: Backend): Promise<SentLog> {
  return parseLog(await b.read(LOG));
}

/** Changes the log safely: a write that finds another check wrote in between is redone. */
export function updateSentLog(b: Backend, change: (log: SentLog) => SentLog | undefined): Promise<SentLog> {
  return updateFile(b, LOG, parseLog, change);
}
