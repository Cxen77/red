import { createProjectSchema, updateProjectSchema } from "@hotfix/shared";
import { normalizeGeneric } from "@hotfix/shared/logs";
import { Router } from "express";
import { param, parseBody, workspaceId } from "../../lib/http";
import { requireAuth } from "../../middleware/auth";
import { ingestEvents } from "../ingest/ingest.service";
import * as projects from "./projects.service";

export const projectsRouter = Router();
projectsRouter.use(requireAuth);

projectsRouter.get("/", async (req, res) => {
  res.json({ projects: await projects.listProjects(workspaceId(req)) });
});

projectsRouter.post("/", async (req, res) => {
  const project = await projects.createProject(
    workspaceId(req),
    req.auth!.userId,
    parseBody(createProjectSchema, req),
  );
  res.status(201).json({ project });
});

projectsRouter.get("/:id", async (req, res) => {
  res.json({ project: await projects.getProjectDTO(workspaceId(req), param(req, "id")) });
});

const SAMPLE_ERROR = `TypeError: Cannot read properties of undefined (reading 'email')
    at getUser (/var/task/src/lib/auth.ts:42:18)
    at async DashboardPage (/var/task/src/app/dashboard/page.tsx:12:16)`;

projectsRouter.post("/:id/sample", async (req, res) => {
  const project = await projects.getProject(workspaceId(req), param(req, "id"));
  const event = normalizeGeneric({
    message: "Cannot read properties of undefined (reading 'email')",
    stack: SAMPLE_ERROR,
    // An environment the project accepts, so its environment filter doesn't drop the sample.
    environment: project.environments[0] ?? "test",
  });
  res.json(await ingestEvents(project, [event], { sample: true }));
});

projectsRouter.patch("/:id", async (req, res) => {
  const project = await projects.updateProject(
    workspaceId(req),
    req.auth!.userId,
    param(req, "id"),
    parseBody(updateProjectSchema, req),
  );
  res.json({ project });
});

projectsRouter.post("/:id/rotate-key", async (req, res) => {
  res.json({ project: await projects.rotateIngestKey(workspaceId(req), param(req, "id")) });
});

projectsRouter.delete("/:id", async (req, res) => {
  await projects.deleteProject(workspaceId(req), param(req, "id"));
  res.status(204).end();
});
