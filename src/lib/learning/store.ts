/** The seller's sale records in the private Blob store: one file, newest sale first, at most 2,000. */
import { updateFile, type Backend } from "../comps/store";
import type { SaleOutcome } from "./outcomes";

const PATH = "learning/outcomes.json";
const KEEP = 2000;

function parseOutcomes(text: string | null): SaleOutcome[] {
  if (text === null) return [];
  const v = JSON.parse(text) as unknown;
  if (!Array.isArray(v)) throw new Error(`${PATH} is not readable.`);
  return v as SaleOutcome[];
}

export async function readOutcomes(b: Backend): Promise<SaleOutcome[]> {
  return parseOutcomes(await b.read(PATH));
}

/**
 * Adds the record; the same CD and sale date replaces the earlier one (an edited sale). A conditional write, redone
 * when another sale was saved meanwhile, so two "Mark as sold" taps close together both stay.
 */
export async function recordOutcome(b: Backend, outcome: SaleOutcome): Promise<void> {
  await updateFile(b, PATH, parseOutcomes, (saved) => {
    const rest = saved.filter((o) => !(o.key === outcome.key && o.soldAt === outcome.soldAt));
    return [outcome, ...rest].sort((x, y) => y.soldAt.localeCompare(x.soldAt)).slice(0, KEEP);
  });
}
