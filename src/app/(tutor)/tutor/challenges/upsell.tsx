import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";

/** What a tutor sees instead of the authoring tools when their plan or verification does not include them. */
export function ChallengeUpsell({ reason }: { reason: string }) {
  const verify = /verif/i.test(reason);
  return (
    <>
      <PageHeader eyebrow="Tutor" title="My challenges" />
      <EmptyState
        title="Challenges are for paid plans"
        description={reason}
        action={<ButtonLink href={verify ? "/verify" : "/tutor/subscription"}>{verify ? "Go to verification" : "See the plans"}</ButtonLink>}
      />
    </>
  );
}
