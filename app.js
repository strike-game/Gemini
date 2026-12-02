const GROQ_API_BASE = "https://api.groq.com/openai/v1/";
const DEFAULT_MODEL = "openai/gpt-oss-120b";
const STORAGE_KEY = "gemini-groq-api-key";
const CHATS_KEY = "gemini-chat-history";
const MODEL_KEY = "gemini-groq-model";
const PROXY_STATUS_URL = new URL("./api/groq/status", location.href);

const welcome = document.querySelector("#welcome");
const conversation = document.querySelector("#conversation");
const form = document.querySelector("#composer-form");
const promptInput = document.querySelector("#prompt-input");
const sendButton = document.querySelector("#send-button");
const settingsDialog = document.querySelector("#settings-dialog");
const apiKeyInput = document.querySelector("#api-key-input");
const settingsError = document.querySelector("#settings-error");
const drawer = document.querySelector("#drawer");
const scrim = document.querySelector("#scrim");
const historyContainer = document.querySelector("#chat-history");
const modelChip = document.querySelector("#model-chip");
const modelMenu = document.querySelector("#model-menu");
const modelName = document.querySelector("#model-name");
const modelOptions = document.querySelector("#model-options");
const modelMenuHint = document.querySelector("#model-menu-hint");

let messages = [];
let chats = loadChats();
let availableModels = [];
let selectedModel = loadSavedModel();
let activeChatId = null;
let requestPending = false;
let loadingModels = false;
let localProxyCheck;

async function groqRequest(path, options) {
  if (!localProxyCheck) {
    localProxyCheck = fetch(PROXY_STATUS_URL)
      .then((response) => response.headers.get("X-Gemini-Groq-Proxy") === "local")
      .catch(() => false);
  }
  if (await localProxyCheck) return fetch(new URL(`./api/groq/${path}`, location.href), options);
  return fetch(new URL(path, GROQ_API_BASE), options);
}

function loadChats() {
  try {
    const saved = JSON.parse(localStorage.getItem(CHATS_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter((chat) => Array.isArray(chat.messages)) : [];
  } catch {
    return [];
  }
}

function loadSavedModel() {
  try {
    return localStorage.getItem(MODEL_KEY) || "";
  } catch {
    return "";
  }
}

function saveChats() {
  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(chats.slice(0, 30)));
  } catch {
    showError("This browser couldn't save your chat history.");
  }
}

function openSettings() {
  apiKeyInput.value = sessionStorage.getItem(STORAGE_KEY) || "";
  settingsError.textContent = "";
  settingsDialog.showModal();
  setTimeout(() => apiKeyInput.focus(), 0);
}

function formatModelName(id) {
  const knownNames = {
    "openai/gpt-oss-120b": "GPT-oss-120b",
    "openai/gpt-oss-20b": "GPT-oss-20b",
  };
  if (knownNames[id]) return knownNames[id];
  return id.split("/").at(-1).split(/[-_]/).map((part) => {
    if (/^\d+b$/i.test(part)) return part.toUpperCase();
    return part.charAt(0).toUpperCase() + part.slice(1);
  }).join(" ");
}

function renderModels() {
  modelOptions.replaceChildren();
  for (const model of availableModels) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "model-option";
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", String(model.id === selectedModel));
    option.textContent = formatModelName(model.id);
    option.addEventListener("click", () => {
      selectedModel = model.id;
      try {
        localStorage.setItem(MODEL_KEY, selectedModel);
      } catch {
        modelMenuHint.textContent = "The model is selected for this tab, but couldn't be saved.";
        modelMenuHint.classList.add("error");
      }
      updateModelLabel();
      renderModels();
      closeModelMenu();
    });
    modelOptions.append(option);
  }
}

function updateModelLabel() {
  modelName.textContent = selectedModel ? formatModelName(selectedModel) : "Choose model";
  modelChip.setAttribute("aria-label", selectedModel ? `Choose model. Current model: ${formatModelName(selectedModel)}` : "Choose a Groq model");
}

function showModelMessage(message, isError = false) {
  modelMenuHint.textContent = message;
  modelMenuHint.classList.toggle("error", isError);
}

async function loadModels() {
  const apiKey = sessionStorage.getItem(STORAGE_KEY);
  if (!apiKey) {
    availableModels = [];
    renderModels();
    showModelMessage("Add your Groq API key in Settings to load available models.");
    return false;
  }
  if (loadingModels) return false;
  loadingModels = true;
  showModelMessage("Loading available models…");
  document.querySelector("#refresh-models").disabled = true;
  try {
    const response = await groqRequest("models", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = result?.error?.message || `Groq returned HTTP ${response.status}.`;
      showModelMessage(response.status === 401 ? "Groq rejected this API key. Check it in Settings." : detail, true);
      return false;
    }
    if (!Array.isArray(result?.data)) {
      showModelMessage("Groq's models endpoint returned an unexpected response.", true);
      return false;
    }
    availableModels = result.data
      .filter((model) => typeof model?.id === "string" && model.active !== false && model.decommissioned !== true)
      .filter((model) => !/(whisper|transcri|embed|tts|speech|audio|guard|safety|prompt.?guard)/i.test(model.id))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (availableModels.length === 0) {
      showModelMessage("Groq returned no active chat models for this key.", true);
      return false;
    }
    if (!availableModels.some((model) => model.id === selectedModel)) {
      selectedModel = availableModels.some((model) => model.id === DEFAULT_MODEL)
        ? DEFAULT_MODEL
        : availableModels[0].id;
      try {
        localStorage.setItem(MODEL_KEY, selectedModel);
      } catch {
        // The current selection still works for this page session.
      }
    }
    updateModelLabel();
    renderModels();
    showModelMessage(`${availableModels.length} available chat models`);
    return true;
  } catch (error) {
    const message = error instanceof TypeError
      ? `Couldn't reach Groq through the local proxy or browser connection (${error.message || "network error"}).`
      : error.message || "Couldn't load Groq models.";
    showModelMessage(message, true);
    return false;
  } finally {
    loadingModels = false;
    document.querySelector("#refresh-models").disabled = false;
  }
}

function closeModelMenu() {
  modelMenu.hidden = true;
  modelChip.setAttribute("aria-expanded", "false");
}

async function toggleModelMenu() {
  if (!modelMenu.hidden) {
    closeModelMenu();
    return;
  }
  modelMenu.hidden = false;
  modelChip.setAttribute("aria-expanded", "true");
  if (!sessionStorage.getItem(STORAGE_KEY)) {
    showModelMessage("Add your Groq API key in Settings to load available models.");
  } else if (availableModels.length === 0) {
    await loadModels();
  }
}

function setDrawer(open) {
  drawer.classList.toggle("open", open);
  drawer.setAttribute("aria-hidden", String(!open));
  scrim.classList.toggle("visible", open);
  document.querySelector("#menu-button").setAttribute("aria-expanded", String(open));
}

function newChat() {
  if (requestPending) return;
  messages = [];
  activeChatId = null;
  conversation.replaceChildren();
  conversation.classList.remove("active");
  welcome.hidden = false;
  promptInput.value = "";
  updateSendButton();
  renderHistory();
}

function renderHistory() {
  historyContainer.replaceChildren();
  for (const chat of chats) {
    const button = document.createElement("button");
    button.className = `history-item${chat.id === activeChatId ? " selected" : ""}`;
    button.type = "button";
    button.textContent = chat.title || "New conversation";
    button.addEventListener("click", () => openChat(chat.id));
    historyContainer.append(button);
  }
}

function openChat(id) {
  const chat = chats.find((item) => item.id === id);
  if (!chat) return;
  activeChatId = id;
  messages = chat.messages.map(({ role, content }) => ({ role, content }));
  welcome.hidden = true;
  conversation.classList.add("active");
  conversation.replaceChildren();
  for (const message of messages) renderMessage(message.role, message.content);
  renderHistory();
  setDrawer(false);
  window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
}

function persistCurrentChat() {
  if (!activeChatId) {
    activeChatId = crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
  const firstUserMessage = messages.find((message) => message.role === "user")?.content || "New conversation";
  const existingIndex = chats.findIndex((chat) => chat.id === activeChatId);
  const chat = { id: activeChatId, title: firstUserMessage.slice(0, 48), messages: [...messages] };
  if (existingIndex >= 0) chats[existingIndex] = chat;
  else chats.unshift(chat);
  chats = chats.slice(0, 30);
  saveChats();
  renderHistory();
}

function renderMessage(role, content, isError = false) {
  const message = document.createElement("article");
  message.className = `message ${role}${isError ? " message-error" : ""}`;
  const body = document.createElement("div");
  body.className = "message-body";
  body.textContent = content;
  if (role === "assistant") {
    const avatar = document.createElement("div");
    avatar.className = "assistant-avatar";
    const mark = document.createElement("div");
    mark.className = "gemini-mark";
    mark.setAttribute("aria-hidden", "true");
    avatar.append(mark);
    const contentColumn = document.createElement("div");
    contentColumn.className = "assistant-content";
    contentColumn.append(body);
    if (!isError && content) {
      const actions = document.createElement("div");
      actions.className = "message-actions";
      const copy = document.createElement("button");
      copy.type = "button";
      copy.textContent = "Copy";
      copy.setAttribute("aria-label", "Copy response");
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(content);
          copy.textContent = "Copied";
          setTimeout(() => { copy.textContent = "Copy"; }, 1500);
        } catch {
          copy.textContent = "Copy unavailable";
        }
      });
      actions.append(copy);
      contentColumn.append(actions);
    }
    message.append(avatar, contentColumn);
  } else {
    message.append(body);
  }
  conversation.append(message);
  return body;
}

function showError(message) {
  settingsError.textContent = message;
}

function updateSendButton() {
  sendButton.disabled = requestPending || !promptInput.value.trim();
  sendButton.classList.toggle("loading", requestPending);
  sendButton.setAttribute("aria-label", requestPending ? "Waiting for response" : "Send message");
}

function setPending(pending) {
  requestPending = pending;
  form.setAttribute("aria-busy", String(pending));
  updateSendButton();
}

async function submitPrompt(value) {
  const content = value.trim();
  if (!content || requestPending) return;
  const apiKey = sessionStorage.getItem(STORAGE_KEY);
  if (!apiKey) {
    openSettings();
    showError("Add your Groq API key before sending a message.");
    return;
  }
  if (!selectedModel || !availableModels.some((model) => model.id === selectedModel)) {
    const loaded = await loadModels();
    if (!loaded || !selectedModel) {
      modelMenu.hidden = false;
      modelChip.setAttribute("aria-expanded", "true");
      return;
    }
  }
  welcome.hidden = true;
  conversation.classList.add("active");
  messages.push({ role: "user", content });
  renderMessage("user", content);
  promptInput.value = "";
  promptInput.style.height = "auto";
  setPending(true);
  const responseBody = renderMessage("assistant", "");

  try {
    const response = await groqRequest("chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: selectedModel, messages }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = data?.error?.message || `Groq returned HTTP ${response.status}.`;
      if (response.status === 401) {
        throw new Error("Groq rejected this API key. Check it in settings and try again.");
      }
      if (response.status === 429) {
        throw new Error("Groq rate limit reached. Wait a moment and try again.");
      }
      throw new Error(detail);
    }
    const answer = data?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) throw new Error("Groq returned an empty response.");
    responseBody.textContent = answer;
    messages.push({ role: "assistant", content: answer });
    persistCurrentChat();
  } catch (error) {
    if (messages[messages.length - 1]?.role === "user") messages.pop();
    const errorText = error instanceof TypeError
      ? `Couldn't reach Groq through the local proxy or browser connection (${error.message || "network error"}).`
      : error.message || "Something went wrong while contacting Groq.";
    responseBody.textContent = errorText;
    const message = responseBody.parentElement.parentElement;
    message.classList.add("message-error");
    const actions = document.createElement("div");
    actions.className = "message-actions error-actions";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Try again";
    retry.addEventListener("click", () => submitPrompt(content));
    const changeModel = document.createElement("button");
    changeModel.type = "button";
    changeModel.textContent = "Change model";
    changeModel.addEventListener("click", async () => {
      modelMenu.hidden = false;
      modelChip.setAttribute("aria-expanded", "true");
      if (availableModels.length === 0) await loadModels();
    });
    actions.append(retry, changeModel);
    responseBody.parentElement.append(actions);
  } finally {
    setPending(false);
    promptInput.focus();
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
  }
}

document.querySelector("#menu-button").addEventListener("click", () => setDrawer(true));
document.querySelector("#close-drawer").addEventListener("click", () => setDrawer(false));
scrim.addEventListener("click", () => setDrawer(false));
document.querySelector("#new-chat-button").addEventListener("click", () => { newChat(); setDrawer(false); });
document.querySelector("#new-chat-top").addEventListener("click", newChat);
document.querySelector("#drawer-settings").addEventListener("click", () => { setDrawer(false); openSettings(); });
modelChip.addEventListener("click", toggleModelMenu);
document.querySelector("#refresh-models").addEventListener("click", loadModels);
document.addEventListener("pointerdown", (event) => {
  if (!modelMenu.contains(event.target) && !modelChip.contains(event.target)) closeModelMenu();
});
document.querySelector("#save-key").addEventListener("click", async () => {
  const key = apiKeyInput.value.trim();
  if (!key) {
    showError("Enter a Groq API key, or clear the saved key.");
    return;
  }
  if (key !== sessionStorage.getItem(STORAGE_KEY)) {
    availableModels = [];
    selectedModel = "";
    updateModelLabel();
    renderModels();
  }
  sessionStorage.setItem(STORAGE_KEY, key);
  settingsError.textContent = "";
  settingsDialog.close();
  await loadModels();
  modelMenu.hidden = false;
  modelChip.setAttribute("aria-expanded", "true");
});
document.querySelector("#clear-key").addEventListener("click", () => {
  sessionStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(MODEL_KEY);
  availableModels = [];
  selectedModel = "";
  updateModelLabel();
  renderModels();
  closeModelMenu();
  apiKeyInput.value = "";
  settingsError.textContent = "API key cleared from this session.";
});
document.querySelector("#toggle-key").addEventListener("click", (event) => {
  const visible = apiKeyInput.type === "password";
  apiKeyInput.type = visible ? "text" : "password";
  event.currentTarget.textContent = visible ? "Hide" : "Show";
  event.currentTarget.setAttribute("aria-label", visible ? "Hide API key" : "Show API key");
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  submitPrompt(promptInput.value);
});
promptInput.addEventListener("input", () => {
  promptInput.style.height = "auto";
  promptInput.style.height = `${Math.min(promptInput.scrollHeight, 160)}px`;
  updateSendButton();
});
promptInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    form.requestSubmit();
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    setDrawer(false);
    closeModelMenu();
  }
});

renderHistory();
updateModelLabel();
if (sessionStorage.getItem(STORAGE_KEY)) loadModels();
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch((error) => {
    console.error("Service worker registration failed:", error);
  }));
}
