const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const STORE = path.join(DATA_DIR, "store.json");
const PORT = Number(process.env.PORT) || 3000;
const CODE_TTL = 5 * 60 * 1000;
const MAX_BODY = 8 * 1024 * 1024;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const codes = new Map();
const sessions = new Map();
const callSignals = new Map();
let store = { users: [], posts: [], stories: [], instants: [], messages: [], groups: [] };
let writeQueue = Promise.resolve();

async function loadStore() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const saved = JSON.parse(await fs.readFile(STORE, "utf8"));
    store = { ...store, ...saved };
    store.groups ||= [];
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    await persist();
  }
}

function persist() {
  writeQueue = writeQueue.then(async () => {
    const temp = `${STORE}.tmp`;
    await fs.writeFile(temp, JSON.stringify(store, null, 2), { mode: 0o600 });
    await fs.rename(temp, STORE);
  });
  return writeQueue;
}

function id() {
  return crypto.randomUUID();
}

function cleanUser(user) {
  const { passwordHash, ...safe } = user;
  return { ...safe, friends: Array.isArray(safe.friends) ? safe.friends : [] };
}

function json(res, status, value) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(value));
}

function fail(res, status, message) {
  json(res, status, { error: message });
}

async function body(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > MAX_BODY) throw Object.assign(new Error("Request is too large"), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON"), { status: 400 });
  }
}

function tokenFor(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

function auth(req, res) {
  const userId = sessions.get(tokenFor(req));
  const user = store.users.find((entry) => entry.id === userId);
  if (!user) {
    fail(res, 401, "Please log in to continue.");
    return null;
  }
  return user;
}

function string(value, max = 5000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function publicCode(email, purpose, code) {
  return { email, purpose, code, expiresInSeconds: CODE_TTL / 1000 };
}

// Swap this local-only sender for an SMTP/provider adapter in a production deployment.
const localSender = {
  async sendCode(email, purpose, code) {
    console.info(`[local ${purpose} code] ${email}: ${code}`);
    return publicCode(email, purpose, code);
  },
};

function makeCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.randomBytes(6), (byte) => alphabet[byte % alphabet.length]).join("");
}

function issueCode(email, purpose) {
  const code = makeCode();
  codes.set(`${purpose}:${email}`, {
    code,
    expiresAt: Date.now() + CODE_TTL,
    attempts: 0,
  });
  return localSender.sendCode(email, purpose, code);
}

function verifyCode(email, purpose, supplied) {
  const key = `${purpose}:${email}`;
  const entry = codes.get(key);
  if (!entry || entry.expiresAt < Date.now() || entry.attempts >= 5) {
    codes.delete(key);
    return false;
  }
  entry.attempts += 1;
  const candidate = string(supplied, 6).toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(candidate) || !crypto.timingSafeEqual(Buffer.from(entry.code), Buffer.from(candidate))) {
    if (entry.attempts >= 5) codes.delete(key);
    return false;
  }
  codes.delete(key);
  return true;
}

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(password, salt, 64, (error, derived) => {
      if (error) return reject(error);
      resolve(`${salt.toString("hex")}:${derived.toString("hex")}`);
    });
  });
}

function checkPassword(password, saved) {
  return new Promise((resolve, reject) => {
    const [saltHex, hashHex] = saved.split(":");
    crypto.scrypt(password, Buffer.from(saltHex, "hex"), 64, (error, derived) => {
      if (error) return reject(error);
      const expected = Buffer.from(hashHex, "hex");
      resolve(expected.length === derived.length && crypto.timingSafeEqual(expected, derived));
    });
  });
}

function emailValid(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function isImageData(value) {
  if (!value) return true;
  if (typeof value !== "string" || value.length > 7_000_000) return false;
  return /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(value);
}

function sorted(items) {
  return [...items].sort((a, b) => b.createdAt - a.createdAt);
}

async function handleApi(req, res, url) {
  const route = url.pathname;
  if (req.method === "POST" && route === "/api/auth/signup") {
    const data = await body(req);
    const name = string(data.name, 50);
    const email = string(data.email, 254).toLowerCase();
    const password = typeof data.password === "string" ? data.password : "";
    if (name.length < 2) return fail(res, 400, "Name must be at least 2 characters.");
    if (!emailValid(email)) return fail(res, 400, "Enter a valid email address.");
    if (password.length < 8 || password.length > 128) return fail(res, 400, "Password must be 8–128 characters.");
    if (store.users.some((user) => user.email === email)) return fail(res, 409, "An account with that email already exists.");
    const user = {
      id: id(), name, email, passwordHash: await hashPassword(password),
      bio: "", location: "", avatar: "", createdAt: Date.now(), theme: "dark",
      colors: { green: "#55e5a1", red: "#ff5b67" }, following: [], friends: [], highlights: [],
    };
    store.users.push(user);
    await persist();
    return json(res, 201, { user: cleanUser(user) });
  }

  if (req.method === "POST" && route === "/api/auth/login") {
    const data = await body(req);
    const email = string(data.email, 254).toLowerCase();
    const user = store.users.find((entry) => entry.email === email);
    if (!user || !(await checkPassword(String(data.password || ""), user.passwordHash))) {
      return fail(res, 401, "Email or password is incorrect.");
    }
    return json(res, 200, await issueCode(email, "login"));
  }

  if (req.method === "POST" && route === "/api/auth/verify") {
    const data = await body(req);
    const email = string(data.email, 254).toLowerCase();
    if (!verifyCode(email, "login", data.code)) return fail(res, 400, "Code is invalid, expired, or has reached the attempt limit.");
    const user = store.users.find((entry) => entry.email === email);
    if (!user) return fail(res, 404, "Account not found.");
    const token = crypto.randomBytes(32).toString("base64url");
    sessions.set(token, user.id);
    return json(res, 200, { token, user: cleanUser(user) });
  }

  if (req.method === "POST" && route === "/api/auth/reset/request") {
    const data = await body(req);
    const email = string(data.email, 254).toLowerCase();
    if (!emailValid(email)) return fail(res, 400, "Enter a valid email address.");
    if (!store.users.some((user) => user.email === email)) return fail(res, 404, "No account exists for that email.");
    return json(res, 200, await issueCode(email, "reset"));
  }

  if (req.method === "POST" && route === "/api/auth/reset/complete") {
    const data = await body(req);
    const email = string(data.email, 254).toLowerCase();
    const password = typeof data.password === "string" ? data.password : "";
    if (!verifyCode(email, "reset", data.code)) return fail(res, 400, "Code is invalid, expired, or has reached the attempt limit.");
    if (password.length < 8 || password.length > 128) return fail(res, 400, "Password must be 8–128 characters.");
    const user = store.users.find((entry) => entry.email === email);
    if (!user) return fail(res, 404, "Account not found.");
    user.passwordHash = await hashPassword(password);
    await persist();
    return json(res, 200, { message: "Password updated. You can now log in." });
  }

  if (req.method === "POST" && route === "/api/auth/logout") {
    sessions.delete(tokenFor(req));
    return json(res, 200, { ok: true });
  }

  const user = auth(req, res);
  if (!user) return;

  if (req.method === "POST" && route === "/api/account/delete") {
    const data = await body(req);
    if (data.confirmation !== "DELETE") return fail(res, 400, "Type DELETE to confirm permanent account removal.");
    if (!(await checkPassword(String(data.password || ""), user.passwordHash))) return fail(res, 401, "Password is incorrect.");
    const userId = user.id;
    const email = user.email;

    store.users = store.users.filter((entry) => entry.id !== userId);
    const deletedGroups = new Set((store.groups || []).filter((group) => group.ownerId === userId).map((group) => group.id));
    store.groups = (store.groups || []).filter((group) => group.ownerId !== userId).map((group) => ({
      ...group, members: group.members.filter((memberId) => memberId !== userId),
    }));
    for (const other of store.users) {
      other.friends = (other.friends || []).filter((friendId) => friendId !== userId);
      other.following = (other.following || []).filter((followedId) => followedId !== userId);
    }
    store.posts = store.posts.filter((post) => post.userId !== userId);
    for (const post of store.posts) {
      post.likes = (post.likes || []).filter((likerId) => likerId !== userId);
      post.reposts = (post.reposts || []).filter((reposterId) => reposterId !== userId);
      post.comments = (post.comments || []).filter((comment) => comment.userId !== userId);
    }
    store.stories = store.stories.filter((story) => story.userId !== userId);
    store.instants = store.instants.filter((instant) => instant.userId !== userId);
    for (const instant of store.instants) {
      instant.likes = (instant.likes || []).filter((likerId) => likerId !== userId);
      instant.comments = (instant.comments || []).filter((comment) => comment.userId !== userId);
    }
    store.messages = store.messages.filter((message) =>
      message.from !== userId && message.to !== userId && !deletedGroups.has(message.groupId));

    for (const [session, ownerId] of sessions) {
      if (ownerId === userId) sessions.delete(session);
    }
    codes.delete(`login:${email}`);
    codes.delete(`reset:${email}`);
    for (const [recipientId, signals] of callSignals) {
      if (recipientId === userId) callSignals.delete(recipientId);
      else callSignals.set(recipientId, signals.filter((signal) => signal.from !== userId));
    }
    await persist();
    return json(res, 200, { deleted: true });
  }

  if (req.method === "GET" && route === "/api/me") return json(res, 200, cleanUser(user));
  if (req.method === "PATCH" && route === "/api/me") {
    const data = await body(req);
    for (const key of ["name", "bio", "location"]) {
      if (typeof data[key] === "string") user[key] = string(data[key], key === "bio" ? 240 : 60);
    }
    if (data.avatar !== undefined) {
      if (!isImageData(data.avatar)) return fail(res, 400, "Avatar must be a supported image under 5 MB.");
      user.avatar = data.avatar;
    }
    if (["dark", "light", "bubble", "slick"].includes(data.theme)) user.theme = data.theme;
    if (data.colors && /^#[\da-f]{6}$/i.test(data.colors.green) && /^#[\da-f]{6}$/i.test(data.colors.red)) {
      user.colors = { green: data.colors.green, red: data.colors.red };
    }
    await persist();
    return json(res, 200, cleanUser(user));
  }

  if (req.method === "GET" && route === "/api/users") {
    return json(res, 200, store.users.map(cleanUser).sort((a, b) => a.name.localeCompare(b.name)));
  }
  const friendAction = route.match(/^\/api\/friends\/([^/]+)$/);
  if (friendAction && req.method === "POST") {
    const other = store.users.find((entry) => entry.id === friendAction[1]);
    if (!other || other.id === user.id) return fail(res, 404, "That person is not available.");
    user.friends = Array.isArray(user.friends) ? user.friends : [];
    other.friends = Array.isArray(other.friends) ? other.friends : [];
    const isFriend = user.friends.includes(other.id);
    if (isFriend) {
      user.friends = user.friends.filter((friendId) => friendId !== other.id);
      other.friends = other.friends.filter((friendId) => friendId !== user.id);
    } else {
      user.friends.push(other.id);
      other.friends.push(user.id);
    }
    await persist();
    return json(res, 200, { friends: user.friends, isFriend: !isFriend });
  }

  if (route === "/api/posts" && req.method === "GET") return json(res, 200, sorted(store.posts));
  if (route === "/api/posts" && req.method === "POST") {
    const data = await body(req);
    const text = string(data.text, 2000);
    if (!text && !data.image) return fail(res, 400, "Write something or add an image.");
    if (!isImageData(data.image)) return fail(res, 400, "Image must be a supported image under 5 MB.");
    const post = { id: id(), userId: user.id, text, image: data.image || "", createdAt: Date.now(), likes: [], comments: [], shares: 0, reposts: [] };
    store.posts.push(post);
    await persist();
    return json(res, 201, post);
  }
  const postAction = route.match(/^\/api\/posts\/([^/]+)\/(like|comment|share|repost)$/);
  if (postAction && req.method === "POST") {
    const post = store.posts.find((entry) => entry.id === postAction[1]);
    if (!post) return fail(res, 404, "Post not found.");
    const data = await body(req);
    const [, , action] = postAction;
    if (action === "like") post.likes = post.likes.includes(user.id) ? post.likes.filter((id) => id !== user.id) : [...post.likes, user.id];
    if (action === "repost" && !post.reposts.includes(user.id)) post.reposts.push(user.id);
    if (action === "share") post.shares += 1;
    if (action === "comment") {
      const text = string(data.text, 500);
      if (!text) return fail(res, 400, "Comment cannot be empty.");
      post.comments.push({ id: id(), userId: user.id, text, createdAt: Date.now() });
    }
    await persist();
    return json(res, 200, post);
  }

  if (route === "/api/stories" && req.method === "GET") {
    store.stories = store.stories.filter((story) => story.createdAt > Date.now() - 24 * 60 * 60 * 1000);
    return json(res, 200, sorted(store.stories));
  }
  if (route === "/api/stories" && req.method === "POST") {
    const data = await body(req);
    if (!string(data.text, 400) && !data.image) return fail(res, 400, "Add text or an image to your story.");
    if (!isImageData(data.image)) return fail(res, 400, "Unsupported image.");
    const story = { id: id(), userId: user.id, text: string(data.text, 400), image: data.image || "", createdAt: Date.now() };
    store.stories.push(story);
    await persist();
    return json(res, 201, story);
  }
  if (route === "/api/highlights" && req.method === "POST") {
    const data = await body(req);
    const name = string(data.name, 30);
    const story = store.stories.find((entry) => entry.id === data.storyId && entry.userId === user.id);
    if (!name || !story) return fail(res, 400, "Choose a name and one of your active stories.");
    let highlight = user.highlights.find((entry) => entry.name === name);
    if (!highlight) user.highlights.push(highlight = { id: id(), name, stories: [] });
    if (!highlight.stories.includes(story.id)) highlight.stories.push(story.id);
    await persist();
    return json(res, 200, user.highlights);
  }

  if (route === "/api/instants" && req.method === "GET") return json(res, 200, sorted(store.instants));
  if (route === "/api/instants" && req.method === "POST") {
    const data = await body(req);
    if (!data.image || !isImageData(data.image)) return fail(res, 400, "Add a supported image under 5 MB.");
    const instant = { id: id(), userId: user.id, caption: string(data.caption, 300), image: data.image, createdAt: Date.now(), likes: [], comments: [] };
    store.instants.push(instant);
    await persist();
    return json(res, 201, instant);
  }
  const instantLike = route.match(/^\/api\/instants\/([^/]+)\/like$/);
  if (instantLike && req.method === "POST") {
    const instant = store.instants.find((entry) => entry.id === instantLike[1]);
    if (!instant) return fail(res, 404, "Instant not found.");
    instant.likes = instant.likes.includes(user.id) ? instant.likes.filter((id) => id !== user.id) : [...instant.likes, user.id];
    await persist();
    return json(res, 200, instant);
  }

  if (route === "/api/groups" && req.method === "GET") {
    return json(res, 200, store.groups.filter((group) => group.members.includes(user.id)));
  }
  if (route === "/api/groups" && req.method === "POST") {
    const data = await body(req);
    const name = string(data.name, 50);
    const memberIds = [...new Set(Array.isArray(data.members) ? data.members.filter((memberId) => typeof memberId === "string") : [])]
      .filter((memberId) => memberId !== user.id);
    if (name.length < 2) return fail(res, 400, "Group name must be at least 2 characters.");
    if (memberIds.length < 1) return fail(res, 400, "Choose at least one other person for a group.");
    if (memberIds.length > 5) return fail(res, 400, "Groups support up to six people, including you.");
    if (memberIds.some((memberId) => !store.users.some((entry) => entry.id === memberId))) return fail(res, 400, "One or more selected people are unavailable.");
    const group = { id: id(), name, ownerId: user.id, members: [user.id, ...memberIds], createdAt: Date.now() };
    store.groups.push(group);
    await persist();
    return json(res, 201, group);
  }
  if (route === "/api/messages" && req.method === "GET") {
    const other = url.searchParams.get("with");
    const groupId = url.searchParams.get("groupId");
    if (groupId) {
      const group = store.groups.find((entry) => entry.id === groupId && entry.members.includes(user.id));
      if (!group) return fail(res, 404, "Group conversation not found.");
      return json(res, 200, sorted(store.messages.filter((entry) => entry.groupId === groupId)));
    }
    return json(res, 200, sorted(store.messages.filter((entry) => entry.from === user.id || entry.to === user.id)
      .filter((entry) => !other || entry.from === other || entry.to === other)));
  }
  if (route === "/api/messages" && req.method === "POST") {
    const data = await body(req);
    const text = string(data.text, 1000);
    if (!text) return fail(res, 400, "Write a message.");
    let message;
    if (data.groupId) {
      const group = store.groups.find((entry) => entry.id === data.groupId && entry.members.includes(user.id));
      if (!group) return fail(res, 404, "Group conversation not found.");
      message = { id: id(), from: user.id, groupId: group.id, text, createdAt: Date.now() };
    } else {
      const to = store.users.find((entry) => entry.id === data.to);
      if (!to || to.id === user.id) return fail(res, 400, "Choose another user to message.");
      message = { id: id(), from: user.id, to: to.id, text, createdAt: Date.now() };
    }
    store.messages.push(message);
    await persist();
    return json(res, 201, message);
  }

  if (route === "/api/calls/signal" && req.method === "POST") {
    const data = await body(req);
    if (!data.signal || !["offer", "answer", "candidate", "hangup", "join", "leave", "decline"].includes(data.type)) {
      return fail(res, 400, "Invalid call signal.");
    }
    const callId = string(data.callId, 80);
    if (!callId) return fail(res, 400, "Call ID is required.");
    const targets = data.groupId
      ? (() => {
        const group = store.groups.find((entry) => entry.id === data.groupId && entry.members.includes(user.id));
        if (!group) return null;
        if (data.to) return group.members.includes(data.to) && data.to !== user.id ? [data.to] : null;
        return group.members.filter((memberId) => memberId !== user.id);
      })()
      : (store.users.some((entry) => entry.id === data.to && entry.id !== user.id) ? [data.to] : null);
    if (!targets) return fail(res, 404, "Call recipient or group not found.");
    for (const target of targets) {
      const queue = callSignals.get(target) || [];
      queue.push({
        id: id(), from: user.id, type: data.type, signal: data.signal, callType: data.callType,
        callId, groupId: data.groupId || "", to: target, createdAt: Date.now(),
      });
      callSignals.set(target, queue.slice(-100));
    }
    return json(res, 202, { ok: true });
  }
  if (route === "/api/calls/signals" && req.method === "GET") {
    const queue = callSignals.get(user.id) || [];
    callSignals.delete(user.id);
    return json(res, 200, queue);
  }

  return fail(res, 404, "API route not found.");
}

async function serve(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (url.pathname.startsWith("/api/")) {
    try {
      await handleApi(req, res, url);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) fail(res, error.status || 500, error.status ? error.message : "The server could not complete that request.");
    }
    return;
  }
  const requested = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  const filename = path.resolve(ROOT, `.${requested}`);
  if (!filename.startsWith(`${ROOT}${path.sep}`)) return fail(res, 403, "Forbidden.");
  try {
    const content = await fs.readFile(filename);
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filename)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache",
    });
    res.end(content);
  } catch {
    fail(res, 404, "File not found.");
  }
}

loadStore().then(() => {
  http.createServer((req, res) => {
    serve(req, res).catch((error) => {
      console.error(error);
      if (!res.headersSent) fail(res, 500, "Unexpected server error.");
    });
  }).listen(PORT, "0.0.0.0", () => console.log(`La Chat is running at http://localhost:${PORT}`));
}).catch((error) => {
  console.error("Could not initialize local data store:", error);
  process.exitCode = 1;
});
