import "server-only";
import type { FormOptions } from "@/components/product-form";
import { getSettings } from "@/lib/settings";
import { listCategories } from "./products";
import { LEVELS, listExams, listSubjects } from "./reference";

export async function productOptions(scope: "marketplace" | "originals"): Promise<{ options: FormOptions; priceHelp: string }> {
  const [c, s, e, set] = await Promise.all([listCategories(scope), listSubjects(), listExams(), getSettings(["marketplace.min_price_ngn", "marketplace.max_price_ngn"])]);
  const pick = (x: { id: number; name: string }) => ({ id: x.id, name: x.name });
  return {
    options: { categories: c.map(pick), subjects: s.map(pick), exams: e.map(pick), levels: LEVELS.map((l) => ({ value: l.value, label: l.label })) },
    priceHelp: `From ₦${set["marketplace.min_price_ngn"].toLocaleString("en-NG")} to ₦${set["marketplace.max_price_ngn"].toLocaleString("en-NG")}, or 0 for free.`,
  };
}
