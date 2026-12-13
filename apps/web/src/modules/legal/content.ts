import { HOSTED_LIMITS, HOSTED_PRICES } from "@hotfix/shared";

/**
 * The hosted instance's terms, privacy policy and refund policy. Plain language, written for
 * this service. Review them (and the operator details below) before going live.
 */
const OPERATOR = "Anshu Kumar, India";
// Required for hosted builds (next.config.ts checks), where these pages exist.
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "";
const UPDATED = "December 2026";
const SERVICE = "IncidentLens at incidentlens.dev";

export interface LegalDoc {
  title: string;
  updated: string;
  intro: string;
  sections: { heading: string; body: string[] }[];
}

export const TERMS: LegalDoc = {
  title: "Terms of service",
  updated: UPDATED,
  intro: `These terms cover your use of ${SERVICE}, run by ${OPERATOR} ("we"). By signing in you agree to them. If you run IncidentLens on your own server, these terms don't apply: the Apache 2.0 license does.`,
  sections: [
    {
      heading: "The service",
      body: [
        "IncidentLens watches the errors your apps send it, asks the AI model you choose to diagnose them, tests proposed fixes in a sandbox you provide, and opens pull requests on GitHub repositories you connect. You decide what gets merged.",
        "Diagnoses and patches are written by an AI model and can be wrong. Review every pull request before you merge it. You are responsible for the code you merge and run.",
      ],
    },
    {
      heading: "Your account",
      body: [
        "You sign in with GitHub. Keep your GitHub account secure: anyone who can sign in as you can act in your workspace.",
        "You may only connect repositories you are allowed to change, and you must have the right to send their code and errors to the providers you configure.",
      ],
    },
    {
      heading: "Your keys and other providers",
      body: [
        "IncidentLens uses the model provider, E2B sandbox, and chat or paging tools you set up, with your own keys. Those providers bill you directly and their terms apply to that use. We aren't responsible for their charges, outages or how they handle data.",
      ],
    },
    {
      heading: "Subscriptions and payment",
      body: [
        `A workspace needs a subscription: $${HOSTED_PRICES.monthly} a month, plus any taxes shown at checkout. There is no free trial; the open-source version is free to run yourself. Payments are handled by Polar, the merchant of record, whose terms apply to the purchase.`,
        "Access starts as soon as the payment goes through. Subscriptions renew every month until you cancel. You can cancel any time under Billing and keep access until the end of the month you paid for. Refunds follow the refund and cancellation policy.",
        "We may change the price for new subscriptions at any time. For an existing subscription, we'll email you at least 30 days before a higher price applies, and it starts at a renewal after that notice. If you don't accept it, cancel before that renewal.",
      ],
    },
    {
      heading: "Fair use",
      body: [
        `The hosted service has limits so it stays fast for everyone: ${HOSTED_LIMITS.projects} projects and ${HOSTED_LIMITS.channels} channels per workspace (${HOSTED_LIMITS.telegramChannels} of them Telegram), ${HOSTED_LIMITS.incidentsPerDay} new incidents and ${HOSTED_LIMITS.releasesPerDay} new releases a day. Adding a project or channel past the limit shows an error. Past the daily limits, new kinds of errors and new releases are skipped until the next day (UTC), while errors you already have keep counting.`,
        "Don't use IncidentLens to break the law, to attack or probe systems you don't own, to send spam, or to get around these limits or anyone's access controls. We may suspend workspaces that do.",
      ],
    },
    {
      heading: "When a subscription ends",
      body: [
        "If a subscription ends, is refunded or is disputed with your bank, the workspace stops working. Its projects, incidents, channels and saved keys are deleted 30 days later unless you subscribe again. You can delete your account and its data at any time in Settings.",
      ],
    },
    {
      heading: "If we stop the hosted service",
      body: [
        "We may discontinue the hosted service. If we do, we'll email you at least 30 days before, stop renewals, and give you time to export what you need or move to a self-hosted IncidentLens. If access ends before the end of a period you already paid for, we'll refund the unused part.",
      ],
    },
    {
      heading: "No warranty",
      body: [
        'IncidentLens is provided "as is". We work to keep it running and correct, but we don\'t promise it will be uninterrupted, error free, or that every diagnosis or fix will be right.',
      ],
    },
    {
      heading: "Liability",
      body: [
        "To the extent the law allows, we aren't liable for indirect or consequential losses, such as lost profits or data, or for losses caused by code you merged. Our total liability for any claim is limited to what you paid us in the 12 months before it.",
      ],
    },
    {
      heading: "Changes and contact",
      body: [
        "We may update these terms. If a change matters, we'll tell you by email or in the app before it takes effect. Using IncidentLens after that means you accept the new terms.",
        `Questions: ${CONTACT}.`,
      ],
    },
  ],
};

export const PRIVACY: LegalDoc = {
  title: "Privacy policy",
  updated: UPDATED,
  intro: `This policy explains what ${SERVICE} collects, why, and who else sees it. We collect only what the service needs and never sell it.`,
  sections: [
    {
      heading: "What we collect",
      body: [
        "Your GitHub profile when you sign in: name, email address, avatar and account id, plus the sign-in token GitHub gives us, stored encrypted.",
        "What you set up: projects, notification channels, and the keys you add for your model, E2B and chat tools, stored encrypted.",
        "What your apps send: error messages, stack traces, request metrics and release names. From these IncidentLens creates incidents, diagnoses, patches and regression tests, and keeps the short pieces of your code they cite.",
        "Your subscription status from Polar. We never see or store your card details.",
        "Server logs with IP addresses, kept for a short time to run and secure the service.",
        "Basic usage analytics on incidentlens.dev: pages visited, button clicks on the site, and product milestones such as sign-up, subscription changes, project setup and fix PR outcomes. Once you sign in, these events are tied to your internal account id so we can see whether IncidentLens works for you. When you create an account, we also note where you came from: the utm_source, utm_medium and utm_campaign tags of the link you followed, if any, and the domain of the site that sent you, never the full address. We don't send your code, stack traces, incident text, keys or email address to analytics.",
      ],
    },
    {
      heading: "Your code",
      body: [
        "To diagnose an error, IncidentLens reads the files the stack trace points at from GitHub and sends them to the model you configured. To test a fix, the repository at the relevant commit goes to your E2B sandbox. We don't keep copies of your repository.",
      ],
    },
    {
      heading: "Who else processes data",
      body: [
        "Render hosts the service and its database. GitHub signs you in and holds your repositories. Polar handles payment and tax as the merchant of record. The model provider, E2B and the chat or paging tools you configure receive what IncidentLens sends them on your behalf, under your own accounts with them.",
        "PostHog (EU cloud) processes usage analytics on our behalf, with IP address capture turned off.",
      ],
    },
    {
      heading: "Cookies",
      body: [
        "One session cookie keeps you signed in. There are no advertising or tracking cookies. Analytics runs in page memory without cookies or local storage; if you opt out of browser analytics, we save that choice in your browser's local storage so it sticks.",
      ],
    },
    {
      heading: "How long we keep it",
      body: [
        "Older events of an incident are trimmed as new ones arrive. A workspace's data is deleted 30 days after its subscription ends, unless it subscribes again. Deleting your account in Settings removes your profile and any workspace only you belong to, right away. Payment records are kept by Polar as the law requires. Analytics events in PostHog are kept for up to 1 year, and you can ask us to delete events tied to your account id at any time. We also keep daily and weekly product totals, such as how many workspaces signed up or paid that day, for as long as the service runs. They are plain counts with no account, workspace or other id, so nothing in them can be traced back to you.",
      ],
    },
    {
      heading: "Your choices",
      body: [
        `You can opt out of browser analytics below or in Settings. You can also see and change your data in the app, and delete your account in Settings. For a copy of your data, deletion of analytics records, or any other request, write to ${CONTACT}.`,
      ],
    },
  ],
};

export const REFUNDS: LegalDoc = {
  title: "Refund and cancellation policy",
  updated: UPDATED,
  intro:
    "Payments are processed by Polar, the merchant of record, whose buyer terms apply to every purchase. Any refund goes back to your original payment method.",
  sections: [
    {
      heading: "Cancelling",
      body: [
        "Subscriptions renew every month until you cancel. Cancel any time under Billing, then Manage billing, before your next renewal date. Cancelling stops future charges, and you keep access until the end of the month you already paid for.",
      ],
    },
    {
      heading: "Refunds",
      body: [
        "IncidentLens is a digital service you can use as soon as you pay, and its open-source version is free to try on your own server first. So payments, the first one and renewals alike, aren't refundable once access starts, and we don't refund unused days of a month. The exceptions are below.",
        `If you were charged twice or charged by mistake, write to ${CONTACT} within 7 days and we'll refund the charge in full.`,
        "Nothing in this policy limits rights you have under consumer law that can't be waived.",
        "A payment refunded in full, or disputed with your bank, ends the subscription and the workspace's access right away.",
      ],
    },
    {
      heading: "If the service fails",
      body: [
        "If the hosted service is down or broken for a long stretch because of a problem on our side, write to us and we'll extend your current billing period to cover the time you lost.",
      ],
    },
    {
      heading: "Provider charges",
      body: [
        "Charges from your model provider, E2B or other tools you use with IncidentLens are between you and them, so we can't refund those.",
      ],
    },
  ],
};
