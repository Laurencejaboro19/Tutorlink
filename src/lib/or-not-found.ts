import "server-only";
import { notFound } from "next/navigation";
import { DomainError } from "./result";

/** For pages: a record that is not there shows "page not found", not an error page. */
export async function orNotFound<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof DomainError && e.code === "not_found") notFound();
    // 22P02: the address holds something that is not an id at all.
    if (((e as { cause?: { code?: string } })?.cause?.code ?? (e as { code?: string })?.code) === "22P02") notFound();
    throw e;
  }
}
