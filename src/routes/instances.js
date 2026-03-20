import { Router } from "express";
import { readFileSync, writeFileSync, existsSync } from "fs";

const router = Router();

// Show add form
router.get("/add", (req, res) => {
  res.render("instance-form", {
    title: "Add Instance",
    instance: null,
    instanceKey: "",
    isEdit: false,
    error: null,
  });
});

// Show edit form
router.get("/edit/:key", (req, res) => {
  const config = req.app.locals.loadConfig();
  const instance = config.instances[req.params.key];

  if (!instance) {
    return res.redirect("/?error=Instance not found");
  }

  const env = req.app.locals.loadEnv();
  let apiKeyValue = instance.apiKey || "";
  if (req.app.locals.isEnvVar(apiKeyValue)) {
    apiKeyValue = env[apiKeyValue] || "";
  }

  res.render("instance-form", {
    title: "Edit Instance",
    instance: { ...instance, apiKeyValue },
    instanceKey: req.params.key,
    isEdit: true,
    error: null,
  });
});

// Create instance
router.post("/add", (req, res) => {
  const { key, label, baseUrl, apiKey, defaultProject, storeAsEnv, isDefault } = req.body;

  if (!key || !baseUrl || !apiKey) {
    return res.render("instance-form", {
      title: "Add Instance",
      instance: req.body,
      instanceKey: key || "",
      isEdit: false,
      error: "Key, Base URL, and API Key are required",
    });
  }

  const config = req.app.locals.loadConfig();

  if (config.instances[key]) {
    return res.render("instance-form", {
      title: "Add Instance",
      instance: req.body,
      instanceKey: key,
      isEdit: false,
      error: `Instance "${key}" already exists`,
    });
  }

  let finalApiKey = apiKey;
  if (storeAsEnv === "on") {
    const envVarName = `BACKLOG_${key.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`;
    const env = req.app.locals.loadEnv();
    env[envVarName] = apiKey;
    req.app.locals.saveEnv(env);
    finalApiKey = envVarName;
  }

  config.instances[key] = {
    label: label || key,
    baseUrl: baseUrl.replace(/\/$/, ""),
    apiKey: finalApiKey,
    defaultProject: defaultProject || "",
  };

  if (isDefault === "on" || !config.default) {
    config.default = key;
  }

  req.app.locals.saveConfig(config);
  res.redirect("/?success=Instance added successfully");
});

// Update instance
router.post("/edit/:key", (req, res) => {
  const { label, baseUrl, apiKey, defaultProject, storeAsEnv, isDefault } = req.body;
  const originalKey = req.params.key;

  if (!baseUrl || !apiKey) {
    return res.render("instance-form", {
      title: "Edit Instance",
      instance: { ...req.body, apiKeyValue: apiKey },
      instanceKey: originalKey,
      isEdit: true,
      error: "Base URL and API Key are required",
    });
  }

  const config = req.app.locals.loadConfig();

  if (!config.instances[originalKey]) {
    return res.redirect("/?error=Instance not found");
  }

  let finalApiKey = apiKey;
  if (storeAsEnv === "on") {
    const envVarName = `BACKLOG_${originalKey.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`;
    const env = req.app.locals.loadEnv();
    env[envVarName] = apiKey;
    req.app.locals.saveEnv(env);
    finalApiKey = envVarName;
  }

  config.instances[originalKey] = {
    label: label || originalKey,
    baseUrl: baseUrl.replace(/\/$/, ""),
    apiKey: finalApiKey,
    defaultProject: defaultProject || "",
  };

  if (isDefault === "on") {
    config.default = originalKey;
  }

  req.app.locals.saveConfig(config);
  res.redirect("/?success=Instance updated successfully");
});

// Delete instance
router.post("/delete/:key", (req, res) => {
  const key = req.params.key;
  const config = req.app.locals.loadConfig();

  if (!config.instances[key]) {
    return res.redirect("/?error=Instance not found");
  }

  delete config.instances[key];

  if (config.default === key) {
    const remaining = Object.keys(config.instances);
    config.default = remaining[0] || "";
  }

  req.app.locals.saveConfig(config);
  res.redirect("/?success=Instance deleted successfully");
});

// Set as default
router.post("/set-default/:key", (req, res) => {
  const key = req.params.key;
  const config = req.app.locals.loadConfig();

  if (!config.instances[key]) {
    return res.redirect("/?error=Instance not found");
  }

  config.default = key;
  req.app.locals.saveConfig(config);
  res.redirect("/?success=Default instance updated");
});

// Test connection
router.post("/test/:key", async (req, res) => {
  const key = req.params.key;
  const config = req.app.locals.loadConfig();
  const instance = config.instances[key];

  if (!instance) {
    return res.status(404).json({ error: "Instance not found" });
  }

  let apiKey = instance.apiKey;
  if (req.app.locals.isEnvVar(apiKey)) {
    const env = req.app.locals.loadEnv();
    apiKey = env[apiKey] || "";
  }

  try {
    const axios = (await import("axios")).default;
    const resp = await axios.get(`${instance.baseUrl}/api/v2/space`, {
      params: { apiKey },
      timeout: 5000,
    });
    res.json({
      success: true,
      space: resp.data.spaceKey || resp.data.name,
      message: `Connected to ${resp.data.name || resp.data.spaceKey}`,
    });
  } catch (err) {
    res.json({
      success: false,
      message: err.response?.data?.message || err.message,
    });
  }
});

export default router;
