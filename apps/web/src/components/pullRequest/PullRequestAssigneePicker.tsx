import { useAtomCommand } from "~/state/use-atom-command";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestAssigneeCandidate, PullRequestRef } from "@t3tools/contracts/pullRequest";
import {
  emptySelection,
  isSelected,
  changeBatches,
  selectionChanges,
  toggleSelection,
} from "@t3tools/client-runtime/pull-request-selection";
import { CheckIcon, UserRoundPlusIcon } from "lucide-react";
import { msg, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { pullRequestEnvironment } from "~/state/pullRequests";
import { useEnvironmentQuery } from "~/state/query";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";

import { toastManager } from "../ui/toast";
import { PullRequestCandidatePicker } from "./PullRequestCandidatePicker";
import { PullRequestActorLabel } from "./pullRequestPresentation";
import { readableFailure } from "./pullRequestDetail.logic";

/**
 * Assigning someone, from the row that says who is already assigned. The people who may be
 * assigned are read only once this menu opens, for the same reason as the reviewer picker, and
 * picks are sent when it closes.
 */
export function PullRequestAssigneePicker({
  environmentId,
  reference,
  allowed,
}: {
  environmentId: EnvironmentId;
  reference: PullRequestRef;
  /** False where the host would refuse this account, shown disabled with the reason. */
  allowed: boolean;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState(emptySelection<PullRequestAssigneeCandidate>);

  const candidatesQuery = useEnvironmentQuery(
    open ? pullRequestEnvironment.assigneeCandidates({ environmentId, input: reference }) : null,
    resolve,
  );
  const setAssignees = useAtomCommand(pullRequestEnvironment.setAssignees, {
    reportFailure: false,
  });

  const needle = query.trim().toLowerCase();
  const candidates = (candidatesQuery.data?.candidates ?? []).filter(
    (candidate) =>
      needle.length === 0 ||
      candidate.login.toLowerCase().includes(needle) ||
      (candidate.name ?? "").toLowerCase().includes(needle),
  );

  const send = async (people: ReadonlyArray<PullRequestAssigneeCandidate>, assigned: boolean) => {
    for (const batch of changeBatches(people)) await sendBatch(batch, assigned);
  };
  const sendBatch = async (
    people: ReadonlyArray<PullRequestAssigneeCandidate>,
    assigned: boolean,
  ) => {
    const result = await setAssignees({
      environmentId,
      input: { ...reference, assignees: people.map(({ id }) => id), assigned },
    });
    if (result._tag === "Success") return;
    const logins = people.map((person) => person.login).join(", ");
    toastManager.add({
      type: "error",
      title: assigned
        ? resolve(msg`Could not assign ${{ logins }}`)
        : resolve(msg`Could not unassign ${{ logins }}`),
      description: readableFailure(
        squashAtomCommandFailure(result),
        resolve(
          msg(
            "The host refused it. Check that you have triage access on this repository, and that they still have access to it.",
          ),
        ),
      ),
    });
  };

  const onOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) return;
    const latest = candidatesQuery.data?.candidates ?? [];
    const { add, remove } = selectionChanges(
      draft,
      (key, person) => latest.find((entry) => entry.id === key)?.isAssigned ?? person.isAssigned,
    );
    setDraft(emptySelection());
    void send(remove, false).then(() => send(add, true));
  };

  return (
    <PullRequestCandidatePicker
      icon={<UserRoundPlusIcon className="size-3.5" />}
      label={gt`Assign someone`}
      allowed={allowed}
      disabledReason={gt`Assigning someone needs triage access on this repository`}
      open={open}
      onOpenChange={onOpenChange}
      query={query}
      onQueryChange={setQuery}
      searchLabel={gt`Search people who can be assigned`}
      isPending={candidatesQuery.isPending && candidatesQuery.data === null}
      error={candidatesQuery.data === null ? candidatesQuery.error : null}
      candidates={candidates}
      emptyLabel={gt`Nobody can be assigned on this repository.`}
      noMatchLabel={gt`Nobody who can be assigned matches that.`}
      errorLabel={gt`The people who can be assigned could not be read.`}
      truncated={candidatesQuery.data?.truncated === true}
      truncatedLabel={gt`This repository has more people who can be assigned than are listed here.`}
      candidateKey={(candidate) => candidate.id}
      onSelect={(candidate) =>
        setDraft((current) =>
          toggleSelection(current, candidate.id, candidate, candidate.isAssigned),
        )
      }
    >
      {(candidate) => (
        <>
          <PullRequestActorLabel actor={candidate} className="flex-1" />
          {isSelected(draft, candidate.id, candidate.isAssigned) ? (
            <CheckIcon aria-label={gt`Assigned`} className="size-3.5 shrink-0" />
          ) : null}
        </>
      )}
    </PullRequestCandidatePicker>
  );
}
