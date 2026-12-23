import { z } from "zod";

const optionalId = z.preprocess((v) => (v === "" || v === undefined || v === null ? null : v), z.coerce.number().int().positive().nullable());
export const idField = z.string().uuid();
export const productFields = {
  title: z.string().trim().min(5, "Give it a title of at least 5 letters.").max(160),
  description: z.string().trim().max(6000).default(""),
  categoryId: z.coerce.number({ message: "Choose what kind of material it is." }).int().positive("Choose what kind of material it is."),
  subjectId: optionalId,
  examId: optionalId,
  level: z.enum(["", "primary", "junior_secondary", "senior_secondary", "tertiary", "adult", "postgraduate", "professional"]).default(""),
  length: z.string().trim().max(80).default(""),
  delivery: z.enum(["digital", "physical"]).default("digital"),
  priceNgn: z.string().trim().regex(/^\d{1,7}(\.\d{1,2})?$/, "Enter a price in naira, like 1500."),
};
