#!/usr/bin/env node
import express from "express";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { readFileSync, writeFileSync, existsSync } from "fs";
import instancesRouter from "./routes/instances.js";

dotenv.config();

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const CONFIG_PATH = resolve(ROOT, "backlog-instances.json");
const ENV_PATH = resolve(ROOT, ".env");

const app = express();
const PORT = process.env.UI_PORT || 3456;

app.set("view engine", "ejs");
app.set("views", resolve(__dirname, "views"));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(resolve(__dirname, "public")));

// Helper: load config
function loadConfig() {
  if (existsSync(CONFIG_PATH)) {
    return JSON.parse(readFileSync(CONFIG_PATH, "utf-8"));
  }
  return { default: "", instances: {} };
}

// Helper: save config
function saveConfig(config) {
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n", "utf-8");
}

// Helper: load .env
function loadEnv() {
  if (!existsSync(ENV_PATH)) return {};
  const content = readFileSync(ENV_PATH, "utf-8");
  const env = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    env[key] = val;
  }
  return env;
}

// Helper: save .env
function saveEnv(env) {
  const lines = Object.entries(env).map(([k, v]) => `${k}=${v}`);
  writeFileSync(ENV_PATH, lines.join("\n") + "\n", "utf-8");
}

// Helper: check if value is env var name
function isEnvVar(val) {
  return /^[A-Z_][A-Z0-9_]*$/.test(val);
}

// Make helpers available to routes
app.locals.loadConfig = loadConfig;
app.locals.saveConfig = saveConfig;
app.locals.loadEnv = loadEnv;
app.locals.saveEnv = saveEnv;
app.locals.isEnvVar = isEnvVar;
app.locals.ENV_PATH = ENV_PATH;
app.locals.CONFIG_PATH = CONFIG_PATH;

// Routes
app.get("/", (req, res) => {
  const config = loadConfig();
  const env = loadEnv();
  const instances = Object.entries(config.instances || {}).map(([key, inst]) => {
    let apiKeyDisplay;
    if (isEnvVar(inst.apiKey)) {
      apiKeyDisplay = env[inst.apiKey] ? `***${env[inst.apiKey].slice(-4)}` : `(env: ${inst.apiKey} - not set)`;
    } else if (inst.apiKey) {
      apiKeyDisplay = `***${inst.apiKey.slice(-4)}`;
    } else {
      apiKeyDisplay = "(not set)";
    }
    return {
      key,
      label: inst.label || key,
      baseUrl: inst.baseUrl || "",
      apiKeyDisplay,
      apiKeyIsEnv: isEnvVar(inst.apiKey),
      apiKeyVar: isEnvVar(inst.apiKey) ? inst.apiKey : null,
      defaultProject: inst.defaultProject || "",
      isDefault: key === config.default,
    };
  });

  res.render("index", {
    title: "Backlog MCP - Configuration Manager",
    instances,
    defaultKey: config.default || "",
    instanceCount: instances.length,
  });
});

app.use("/instances", instancesRouter);

app.listen(PORT, () => {
  console.log(`[backlog-mcp-ui] Server running at http://localhost:${PORT}`);
  console.log(`[backlog-mcp-ui] Config: ${CONFIG_PATH}`);
  console.log(`[backlog-mcp-ui] Env: ${ENV_PATH}`);
});
