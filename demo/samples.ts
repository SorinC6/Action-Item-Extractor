export type DemoSample = {
  id: string;
  name: string;
  tip: string;
  text: string;
  // The original samples replay drafts from the local Gemma 4 E4B adapter.
  draftSource?: "example";
  draft: {
    subject: string;
    introduction: string;
    questions: { title: string; question: string }[];
  };
};

export const samples: DemoSample[] = [
  {
    id: "release-planning",
    name: "Release planning",
    tip: "Check which commitments still need an owner or a deadline.",
    text: `Product release notes

- Mina will confirm the rollback threshold by Thursday.
- Jacob will test the export on slow connections.
- TODO: Share the release checklist by Friday.
- Usage was steady last week.`,
    draft: {
      subject: "Meeting Follow-up",
      introduction: "Review of discussion points.",
      questions: [
        {
          title: "Test the export on slow connections",
          question: "When is the test on slow connections due?",
        },
        {
          title: "Share the release checklist",
          question: "Who is responsible for sharing the release checklist?",
        },
      ],
    },
  },
  {
    id: "customer-handoff",
    name: "Customer handoff",
    tip: "See how “she” connects to Nina in the previous sentence.",
    text: `Customer handoff

The customer said the pilot was stable. Nina mentioned the onboarding guide. She'll update the onboarding guide by Wednesday.
Ravi said he'd check the support queue by Tuesday.
Need to send the handoff summary by tomorrow.`,
    draft: {
      subject: "Meeting Follow-up",
      introduction: "Review of discussion points.",
      questions: [
        {
          title: "Send the handoff summary",
          question: "Who is responsible for sending the handoff summary?",
        },
      ],
    },
  },
  {
    id: "support-triage",
    name: "Support triage",
    tip: "Speaker labels tell us who volunteered for each task.",
    text: `Support triage

[09:12] Elena: I’ll update the troubleshooting guide.
[09:14] Imani: I’ll test the password reset flow by Friday.
TODO: Review the beta feedback screenshots by Monday.`,
    draft: {
      subject: "Meeting Follow-up",
      introduction: "A summary of items discussed during the recent meeting.",
      questions: [
        {
          title: "Update the troubleshooting guide",
          question: "What is the deadline for updating the troubleshooting guide?",
        },
        {
          title: "Review the beta feedback screenshots",
          question: "Who is responsible for reviewing the beta feedback screenshots?",
        },
      ],
    },
  },
  {
    id: "daily-standup",
    name: "Daily standup",
    tip: "Val’s repeated update counts once. The rollback question stays in the notes.",
    text: `Mobile standup

[09:03] Jo: Two people hit a crash after the update.
[09:04] Val: I’ll reproduce the crash on Android.
[09:05] Jo: Should we roll back?
[09:06] Jo: I’ll send the crash logs by EOD.

Recap
- Val will reproduce the crash on Android.`,
    draftSource: "example",
    draft: {
      subject: "Android crash investigation",
      introduction: "Here are the next steps from our mobile standup.",
      questions: [
        {
          title: "Reproduce the crash on Android",
          question: "When should we have the steps to reproduce the crash?",
        },
      ],
    },
  },
  {
    id: "event-setup",
    name: "Event setup",
    tip: "Checked items are already done, so they stay off the list.",
    text: `Festival checklist

- [x] Order the wristbands.
- [ ] @lee: Test the ticket scanners before Friday.
- [ ] Events team — Confirm the venue capacity — due: May 14, 2027.
- [ ] Export the guest list by Friday.
- [ ] Book a backup generator.`,
    draftSource: "example",
    draft: {
      subject: "Festival setup",
      introduction: "Here’s what we still need to do before the festival.",
      questions: [
        {
          title: "Export the guest list",
          question: "Who can export the guest list?",
        },
        {
          title: "Book a backup generator",
          question: "Who can book the backup generator, and when do we need to reserve it?",
        },
      ],
    },
  },
  {
    id: "design-review",
    name: "Design review",
    tip: "A decision that depends on approval stays out of the checklist.",
    text: `Checkout redesign

Oana reviewed the prototype. She’ll share it before Tuesday.
If Legal approves, Eli will publish the new copy.
Eli will check the contrast on the payment buttons.
Need to update the error messages by Wednesday.`,
    draftSource: "example",
    draft: {
      subject: "Checkout design review",
      introduction: "Here are the next steps for the checkout redesign.",
      questions: [
        {
          title: "Check the contrast on the payment buttons",
          question: "When should we finish the contrast check?",
        },
        {
          title: "Update the error messages",
          question: "Who will update the error messages?",
        },
      ],
    },
  },
];
