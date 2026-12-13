import { CiAndMerge, Diagnosis, Fixes, Incidents, Recovery, RouteAlerts } from "./concepts";
import { EnvironmentVariables, Models, Notifications, ProjectSettings, Sandbox } from "./configure";
import { Deploy, Introduction, QuickStart } from "./getting-started";
import { Security, Troubleshooting } from "./reference";
import { Cli, HttpApi, Sentry, Vercel } from "./sources";

/** Each docs page's body, by slug. Titles and leads live in ../nav.ts. */
export const CONTENT: Record<string, () => React.ReactNode> = {
  "": Introduction,
  "quick-start": QuickStart,
  deploy: Deploy,
  vercel: Vercel,
  sentry: Sentry,
  cli: Cli,
  "http-api": HttpApi,
  incidents: Incidents,
  "route-alerts": RouteAlerts,
  diagnosis: Diagnosis,
  fixes: Fixes,
  "ci-and-merge": CiAndMerge,
  recovery: Recovery,
  models: Models,
  notifications: Notifications,
  sandbox: Sandbox,
  "project-settings": ProjectSettings,
  "environment-variables": EnvironmentVariables,
  security: Security,
  troubleshooting: Troubleshooting,
};
