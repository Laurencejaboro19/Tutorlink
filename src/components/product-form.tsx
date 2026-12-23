"use client";

import type { ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import type { AdminFormResult } from "@/server/admin-form";

export type FormOptions = { categories: { id: number; name: string }[]; subjects: { id: number; name: string }[]; exams: { id: number; name: string }[]; levels: { value: string; label: string }[] };
export type FormValues = { id?: string; title: string; description: string; categoryId: number | null; subjectId: number | null; examId: number | null; level: string; length: string; priceNgn: string };

/** The details of a product, for sellers and for the publishing team. */
export function ProductForm({ action, options, value, disabled, priceHelp, children }: { action: (p: AdminFormResult, fd: FormData) => Promise<AdminFormResult>; options: FormOptions; value?: FormValues; disabled?: boolean; priceHelp: string; children?: ReactNode }) {
  const v = value;
  return (
    <ActionForm action={action} submitLabel={v?.id ? "Save details" : "Save and continue"} hideSubmit={disabled} className="space-y-4">
      {v?.id && <input type="hidden" name="id" value={v.id} />}
      <fieldset disabled={disabled} className="space-y-4">
        {!v?.id && (
          <Field label="How buyers get it" name="delivery" help="You cannot change this later.">
            <Select id="delivery" name="delivery" defaultValue="digital"><option value="digital">They download or open it online</option><option value="physical">Printed or physical, sent to their address</option></Select>
          </Field>
        )}
        <Field label="Title" name="title" required><Input id="title" name="title" defaultValue={v?.title} maxLength={160} placeholder="WAEC Chemistry past questions, 2015 to 2025" /></Field>
        <Field label="What is inside?" name="description" help="Topics covered, who it is for, and what buyers will be able to do after it."><Textarea id="description" name="description" defaultValue={v?.description} maxLength={6000} className="!min-h-[150px]" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kind of material" name="categoryId" required><Select id="categoryId" name="categoryId" defaultValue={v?.categoryId ?? ""}><option value="">Choose one</option>{options.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Price in naira" name="priceNgn" required help={priceHelp}><Input id="priceNgn" name="priceNgn" inputMode="decimal" defaultValue={v ? String(Number(v.priceNgn)) : ""} /></Field>
          <Field label="Subject" name="subjectId"><Select id="subjectId" name="subjectId" defaultValue={v?.subjectId ?? ""}><option value="">Not one subject</option>{options.subjects.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Level" name="level"><Select id="level" name="level" defaultValue={v?.level ?? ""}><option value="">Any level</option>{options.levels.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></Field>
          <Field label="Exam" name="examId"><Select id="examId" name="examId" defaultValue={v?.examId ?? ""}><option value="">None</option>{options.exams.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Length" name="length" help="For example 48 pages, or 3 hours of video."><Input id="length" name="length" defaultValue={v?.length} maxLength={80} /></Field>
        </div>
        {children}
      </fieldset>
    </ActionForm>
  );
}
