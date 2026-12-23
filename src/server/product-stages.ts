import type { ProductStatus } from "./products";

const IN_WORK: ProductStatus[] = ["draft", "in_development", "submitted", "editorial_review", "academic_review", "rejected"];
export const publishingStageCounts = (by: Partial<Record<ProductStatus, number>>) => ({ published: by.published ?? 0, approved: by.approved ?? 0, inWork: IN_WORK.reduce((n, s) => n + (by[s] ?? 0), 0) });
