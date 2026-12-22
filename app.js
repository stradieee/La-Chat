const app = document.querySelector("#app");
const modalRoot = document.querySelector("#modal-root");
const toastStack = document.querySelector("#toast-stack");
const state = {
  token: sessionStorage.getItem("la-chat-token") || "",
  user: null,
  users: [],
  groups: [],
  posts: [],
  stories: [],
  instants: [],
  page: "home",
  profileId: null,
  chatId: null,
  chatKind: "user",
  chatTimer: null,
  signalTimer: null,
  peer: null,
  callId: null,
  callType: "audio",
  localStream: null,
  remoteAudio: null,
  assistantOpen: false,
  signalWarning: false,
  assistantMessages: [{ mine: false, text: "Hey! I’m SH, your local La Chat helper. Ask me how to use something here." }],
  avatarStudio: { image: null, zoom: 1, angle: 0, x: 0, y: 0 },
};
const themes = [
  { id: "dark", name: "Dark", note: "The original green & red", colors: ["#090c0b", "#111614", "#55e5a1", "#ff5b67"] },
  { id: "light", name: "Light", note: "Airy and easy on the eyes", colors: ["#f4f6f4", "#ffffff", "#178857", "#d83f4b"] },
  { id: "bubble", name: "Bubble", note: "Playful violet & rose", colors: ["#11101b", "#1b1927", "#b892ff", "#ff87b1"] },
  { id: "slick", name: "Slick", note: "Cool blue & coral", colors: ["#0b1018", "#111a25", "#63c8ff", "#ff806c"] },
];

function esc(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function initials(name = "?") {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
}
function avatar(user, extra = "") {
  if (!user) return `<div class="avatar ${extra}">?</div>`;
  return user.avatar
    ? `<img class="avatar ${extra}" src="${user.avatar}" alt="${esc(user.name)}">`
    : `<div class="avatar ${extra}" aria-label="${esc(user.name)}">${esc(initials(user.name))}</div>`;
}
function timeAgo(time) {
  const mins = Math.max(0, Math.floor((Date.now() - time) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
  return `${Math.floor(mins / 1440)}d ago`;
}
function person(id) { return state.users.find((item) => item.id === id) || (state.user?.id === id ? state.user : null); }
function toast(message, kind = "") {
  const node = document.createElement("div");
  node.className = `toast ${kind}`;
  node.textContent = message;
  toastStack.append(node);
  setTimeout(() => node.remove(), 3400);
}
async function request(path, options = {}) {
  const headers = { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}), ...options.headers };
  const response = await fetch(path, { ...options, headers });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && state.token) logout(false);
    throw new Error(result.error || `Request failed (${response.status})`);
  }
  return result;
}
function postJSON(path, data) { return request(path, { method: "POST", body: JSON.stringify(data) }); }
function themeClass(theme) {
  document.body.classList.remove("theme-light", "theme-bubble", "theme-slick");
  if (theme && theme !== "dark") document.body.classList.add(`theme-${theme}`);
  const colors = state.user?.colors;
  if (colors) {
    document.documentElement.style.setProperty("--green", colors.green);
    document.documentElement.style.setProperty("--red", colors.red);
  } else {
    document.documentElement.style.removeProperty("--green");
    document.documentElement.style.removeProperty("--red");
  }
}
function closeModal() { modalRoot.innerHTML = ""; }
function showModal(title, content, options = {}) {
  modalRoot.innerHTML = `<div class="modal-backdrop" data-action="backdrop"><section class="modal ${options.wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-title-row"><div class="modal-title">${esc(title)}</div><button class="modal-close" data-action="close-modal" aria-label="Close">✕</button></div>${content}</section></div>`;
}
function authScreen(view = "login", code = null, email = "") {
  app.classList.remove("hidden");
  state.authView = view;
  const signup = view === "signup";
  const verify = view === "verify";
  const reset = view === "reset" || view === "reset-code";
  const resetCode = view === "reset-code";
  const forgot = view === "forgot";
  const heading = signup ? "Create your account" : verify ? "One more step" : resetCode ? "Choose a new password" : forgot ? "Reset your password" : view === "reset" ? "Check your inbox" : "Welcome back";
  const subtitle = signup ? "Make a space for your people." : verify ? "Enter the one-time code to finish signing in." : reset || forgot ? "We'll help you get back into your account." : "Your people, your place. Sign in to pick up where you left off.";
  let form = "";
  if (signup) form = `<label><span class="field-label">Your name</span><input name="name" class="field" placeholder="How should we call you?" required minlength="2" maxlength="50" autocomplete="name"></label>
    <label><span class="field-label">Email address</span><input name="email" type="email" class="field" placeholder="you@example.com" required autocomplete="email"></label>
    <label><span class="field-label">Password</span><input name="password" type="password" class="field" placeholder="At least 8 characters" required minlength="8" maxlength="128" autocomplete="new-password"></label>
    <button class="button" type="submit">Create account <span>↗</span></button>`;
  else if (verify) form = `<div class="code-hint">A local sign-in code was created for <strong>${esc(email)}</strong>. In this demo it appears here instead of being emailed.</div>
    <div class="code-display">${esc(code || "------")}</div>
    <label><span class="field-label">6-character code</span><input name="code" class="field" placeholder="ABC123" required minlength="6" maxlength="6" autocomplete="one-time-code"></label>
    <button class="button" type="submit">Verify &amp; sign in <span>↗</span></button>`;
  else if (forgot) form = `<label><span class="field-label">Email address</span><input name="email" type="email" class="field" placeholder="you@example.com" required autocomplete="email"></label>
    <button class="button" type="submit">Send reset code <span>↗</span></button>`;
  else if (view === "reset") form = `<div class="code-hint">Your password-reset code for <strong>${esc(email)}</strong> is shown below. It expires in 5 minutes.</div>
    <div class="code-display">${esc(code || "------")}</div>
    <label><span class="field-label">6-character code</span><input name="code" class="field" placeholder="ABC123" required minlength="6" maxlength="6"></label>
    <button class="button" type="submit">Continue <span>↗</span></button>`;
  else if (resetCode) form = `<label><span class="field-label">New password</span><input name="password" type="password" class="field" placeholder="At least 8 characters" required minlength="8" maxlength="128" autocomplete="new-password"></label>
    <button class="button" type="submit">Update password <span>↗</span></button>`;
  else form = `<label><span class="field-label">Email address</span><input name="email" type="email" class="field" placeholder="you@example.com" required autocomplete="email"></label>
    <label><span class="field-label">Password</span><input name="password" type="password" class="field" placeholder="Your password" required autocomplete="current-password"></label>
    <button class="button" type="submit">Continue with email <span>↗</span></button>`;

  app.innerHTML = `<div class="auth-wrap"><section class="auth-art"><div class="auth-logo">la<b>·</b></div><div class="figure" id="auth-figure"><div class="figure-head"></div><div class="figure-body"></div></div><p>Your people, your place.</p></section>
    <section class="auth-panel"><div class="brand"><div class="brand-icon">la</div><div class="brand-name">La Chat<span class="brand-tag">A little world of your own</span></div></div>
    <h1>${heading}</h1><p class="auth-subtitle">${subtitle}</p>
    ${!verify && !reset && !resetCode && !forgot ? `<div class="auth-tabs"><button class="auth-tab ${!signup ? "active" : ""}" data-action="auth-tab" data-view="login">Log in</button><button class="auth-tab ${signup ? "active" : ""}" data-action="auth-tab" data-view="signup">Sign up</button></div>` : ""}
    <form id="auth-form" class="form-stack">${form}<div class="auth-error" role="status"></div></form>
    <div class="auth-footer">${!signup && !verify && !reset && !resetCode && !forgot ? `<button data-action="forgot">Forgot password?</button>` : ""}
    ${verify ? `<button data-action="back-login">Use another account</button>` : ""}
    ${(reset || resetCode) ? `<button data-action="back-login">Back to login</button>` : ""}
    ${forgot ? `<button data-action="back-login">Back to login</button>` : ""}
    ${signup ? `By signing up, you agree to keep this a kind place.` : ""}</div></section></div>`;
  themeClass("dark");
}

async function refreshData() {
  const [me, users, posts, stories, instants] = await Promise.all([
    request("/api/me"), request("/api/users"), request("/api/posts"),
    request("/api/stories"), request("/api/instants"),
  ]);
  state.groups = await request("/api/groups");
  state.user = me;
  state.users = users;
  state.posts = posts;
  state.stories = stories;
  state.instants = instants;
}
function setPage(page) {
  state.page = page;
  renderApp();
}
function header(pageTitle, subtitle) {
  return `<header class="topbar"><div><div class="page-heading">${pageTitle}</div><div class="page-subheading">${subtitle}</div></div>
    <div class="top-actions"><label class="search-box"><span>⌕</span><input id="search-input" placeholder="Search people" aria-label="Search people"></label><button class="icon-button" data-action="open-chat" title="Messages">✉</button><button class="button" data-action="new-post">＋ <span>Post</span></button></div></header>`;
}
function shell(pageTitle, subtitle, content) {
  return `<div class="shell"><aside class="sidebar"><div class="brand"><div class="brand-icon">la</div><div class="brand-name">La Chat<span class="brand-tag">Your people, your place</span></div></div>
    <nav class="nav-list" aria-label="Main navigation">
      ${[["home", "⌂", "Home"], ["instants", "▣", "Instants"], ["messages", "✉", "Messages"], ["friends", "♧", "Friends"], ["profile", "◉", "My profile"]].map(([id, icon, label]) => `<button class="nav-item ${state.page === id ? "active" : ""}" data-action="navigate" data-page="${id}"><span class="nav-icon">${icon}</span>${label}</button>`).join("")}
    </nav><div class="sidebar-spacer"></div><div class="side-note"><strong>Made for your circle.</strong>Share a moment, start a conversation, and make this space yours.</div>
    <div class="sidebar-user" data-action="navigate" data-page="profile"><button class="sidebar-avatar-button" data-action="avatar-studio" aria-label="Open Avatar Studio">${avatar(state.user)}<span>✦</span></button><div><div class="user-name">${esc(state.user.name)}</div><div class="user-handle">${esc(state.user.email)}</div></div><span class="more">···</span></div>
  </aside><main class="main">${header(pageTitle, subtitle)}<div class="content-column">${content}</div></main>
  <aside class="rightbar"><section class="right-section"><div class="right-heading">Your profile hub <span class="online-dot"></span></div>
    <div class="profile-hub" id="mascot-card"><div class="hub-orbit orbit-a"></div><div class="hub-orbit orbit-b"></div><div class="figure-glow"></div><div class="mascot-stage"><div class="figure" id="mascot"><div class="figure-head"><span class="figure-blush blush-left"></span><span class="figure-blush blush-right"></span></div><div class="figure-body"><span class="figure-badge">✦</span></div></div></div>
      <div class="hub-greeting">YOUR LITTLE WORLD</div><div class="hub-name">${esc(state.user.name)}</div><div class="hub-caption">Moss is happy you're here.</div>
      <div class="hub-stats"><div><strong>${state.posts.filter((post) => post.userId === state.user.id).length}</strong><span>posts</span></div><div><strong>${(state.user.friends || []).length}</strong><span>friends</span></div><div><strong>${state.stories.filter((story) => story.userId === state.user.id).length}</strong><span>stories</span></div></div>
      <div class="hub-actions"><button class="button secondary" data-action="navigate" data-page="profile">Edit profile</button><button class="button" data-action="navigate" data-page="friends">＋ Add friends</button></div>
    </div></section>
    <section class="right-section"><div class="right-heading">People to know <button class="muted-link" data-action="navigate" data-page="friends">See all →</button></div><div id="suggestions">${suggestionsHTML()}</div></section>
    <div class="footer-note">La Chat runs on this device. Your data stays in its local store.<br>Be kind. Keep it cozy. ✳</div>
  </aside></div><button class="assistant-fab" data-action="assistant-toggle" title="Chat with SH">SH</button>${state.assistantOpen ? assistantPanel() : ""}`;
}
function suggestionsHTML(query = "") {
  const normalized = query.toLowerCase();
  const people = state.users.filter((user) => user.id !== state.user.id && (!normalized || user.name.toLowerCase().includes(normalized) || user.email.toLowerCase().includes(normalized))).slice(0, 6);
  if (!people.length) return `<div class="empty-state" style="padding:12px 0">No other people yet. Invite someone to sign up on this server.</div>`;
  return people.map((user) => {
    const isFriend = (state.user.friends || []).includes(user.id);
    return `<div class="suggestion">${avatar(user)}<div class="suggestion-info"><div class="suggestion-name">${esc(user.name)}</div><div class="suggestion-handle">${esc(user.email)}</div></div><button class="mini-button ${isFriend ? "is-friend" : ""}" data-action="toggle-friend" data-id="${user.id}">${isFriend ? "✓ Friend" : "+ Add"}</button></div>`;
  }).join("");
}
function storyStrip() {
  const items = state.stories;
  const userIds = [...new Set(items.map((item) => item.userId))];
  return `<section class="stories-section"><div class="section-title-row"><div class="section-title">Stories <span style="color:var(--muted);font-weight:500">· disappear in 24h</span></div><button class="muted-link" data-action="add-story">+ Share</button></div><div class="story-strip">
    <button class="story" data-action="add-story"><div class="story-ring story-add">${avatar(state.user)}</div><span class="story-name">Your story</span></button>
    ${userIds.filter((id) => id !== state.user.id).map((id) => {
      const owner = person(id); if (!owner) return "";
      return `<button class="story" data-action="view-story" data-id="${id}"><div class="story-ring">${avatar(owner)}</div><span class="story-name">${esc(owner.name)}</span></button>`;
    }).join("")}
    ${userIds.includes(state.user.id) ? `<button class="story" data-action="view-story" data-id="${state.user.id}"><div class="story-ring">${avatar(state.user)}</div><span class="story-name">Your story</span></button>` : ""}
  </div></section>`;
}
function postCard(post) {
  const owner = person(post.userId) || { name: "Someone", id: post.userId };
  const liked = post.likes.includes(state.user.id);
  const reposted = post.reposts.includes(state.user.id);
  return `<article class="card post" id="post-${post.id}" data-post="${post.id}"><div class="post-header">${avatar(owner)}<div><div class="post-author">${esc(owner.name)}</div><div class="post-time">${timeAgo(post.createdAt)}</div></div><button class="post-menu" data-action="view-profile" data-id="${owner.id}" aria-label="View profile">···</button></div>
    ${post.text ? `<div class="post-text">${esc(post.text)}</div>` : ""}${post.image ? `<img class="post-image" src="${post.image}" alt="Image shared by ${esc(owner.name)}" loading="lazy">` : ""}
    <div class="post-meta"><span>${post.likes.length ? `♥ ${post.likes.length} ${post.likes.length === 1 ? "like" : "likes"}` : "Be the first to like this"}${post.comments.length ? ` · ${post.comments.length} comments` : ""}</span><span>${post.reposts.length ? `${post.reposts.length} reposts` : ""}${post.shares ? ` · ${post.shares} shares` : ""}</span></div>
    <div class="post-actions"><button class="action-button ${liked ? "liked" : ""}" data-action="post-action" data-id="${post.id}" data-type="like">${liked ? "♥" : "♡"} <span>Like</span></button>
    <button class="action-button" data-action="comment-focus" data-id="${post.id}">▤ <span>Comment</span></button>
    <button class="action-button ${reposted ? "reposted" : ""}" data-action="post-action" data-id="${post.id}" data-type="repost">⟳ <span>${reposted ? "Reposted" : "Repost"}</span></button>
    <button class="action-button" data-action="post-action" data-id="${post.id}" data-type="share">↗ <span>Share</span></button></div>
    ${post.comments.length ? `<div class="comments">${post.comments.slice(-3).map((comment) => `<div class="comment"><strong>${esc(person(comment.userId)?.name || "Someone")}</strong> ${esc(comment.text)}</div>`).join("")}</div>` : ""}
    <form class="comment-form" data-form="comment" data-id="${post.id}"><input name="text" placeholder="Write a comment…" maxlength="500" aria-label="Write a comment"><button class="send-mini" type="submit">Send</button></form></article>`;
}
function feedHTML() {
  const posts = [...state.posts].sort((a, b) => b.createdAt - a.createdAt);
  return `${storyStrip()}<section class="card composer"><div class="composer-top">${avatar(state.user)}<button class="composer-prompt" data-action="new-post">What’s on your mind, ${esc(state.user.name.split(" ")[0])}?</button></div>
    <div class="composer-bottom"><div class="composer-options"><button class="option-button" data-action="new-post">▧ Photo</button><button class="option-button" data-action="add-story">◉ Story</button><button class="option-button" data-action="add-instant">▣ Instant</button></div><button class="mini-button" data-action="new-post">Create</button></div></section>
    <div class="section-title-row"><div class="section-title">Your feed</div><button class="muted-link" data-action="refresh">Newest first ↓</button></div>
    <section class="feed">${posts.length ? posts.map(postCard).join("") : `<div class="card empty-state"><strong>Your feed starts here.</strong>Say hello with your first post, then invite a friend to join your local La Chat.</div>`}</section>`;
}
function profileContent() {
  const user = state.user;
  const ownPosts = state.posts.filter((post) => post.userId === user.id);
  const ownStories = state.stories.filter((story) => story.userId === user.id);
  return `<section class="card" style="padding:20px"><div class="profile-top"><button class="avatar-launch" data-action="avatar-studio" aria-label="Open Avatar Studio">${avatar(user)}<span>✦</span></button><div><div class="post-author" style="font-size:16px">${esc(user.name)}</div><div class="post-time">${esc(user.email)}</div><button class="muted-link avatar-open" data-action="avatar-studio">Open Avatar Studio →</button></div><button class="button secondary" style="margin-left:auto" data-action="edit-profile">Edit profile</button></div>
    <div class="profile-bio">${esc(user.bio || "Add a little intro so people know you.")}${user.location ? `<br>⌖ ${esc(user.location)}` : ""}</div>
    <div class="profile-stats"><span><strong>${ownPosts.length}</strong> posts</span><span><strong>${ownStories.length}</strong> stories</span><span><strong>${user.highlights?.length || 0}</strong> highlights</span></div>
    <div class="section-title-row"><div class="section-title">Highlights</div><button class="muted-link" data-action="add-highlight">+ Add from story</button></div>
    <div class="highlight-row">${(user.highlights || []).map((highlight) => `<div class="highlight"><div class="highlight-circle">✦</div>${esc(highlight.name)}</div>`).join("") || `<span class="post-time">Save a story here to keep it on your profile.</span>`}</div>
    <div class="section-title-row"><div class="section-title">Your posts</div><button class="muted-link" data-action="settings">Themes &amp; colors</button></div></section>
    <section class="feed" style="margin-top:15px">${ownPosts.length ? ownPosts.sort((a, b) => b.createdAt - a.createdAt).map(postCard).join("") : `<div class="card empty-state">Your posts will appear here.</div>`}</section>
    <div style="margin-top:18px"><button class="button secondary" data-action="settings">⚙ Preferences</button> <button class="button secondary" data-action="logout">Log out</button></div>
    <section class="delete-account-card"><div><strong>Delete account</strong><span>Permanently remove your profile and account data from this server.</span></div><button class="button danger" data-action="delete-account">Delete account</button></section>`;
}
function instantContent() {
  const instants = [...state.instants].sort((a, b) => b.createdAt - a.createdAt);
  return `<div class="section-title-row"><div><div class="section-title">Little moments, full screen.</div><div class="page-subheading">Swipe or scroll to explore Instants.</div></div><button class="button" data-action="add-instant">＋ Instant</button></div>
    <section class="instant-feed">${instants.length ? instants.map((instant) => {
      const owner = person(instant.userId) || { name: "Someone" };
      return `<article class="instant-card"><img src="${instant.image}" alt="Instant by ${esc(owner.name)}"><div class="instant-overlay"><div class="instant-user">${avatar(owner)} ${esc(owner.name)}</div><div class="instant-caption">${esc(instant.caption)}</div></div><button class="instant-like ${instant.likes.includes(state.user.id) ? "liked" : ""}" data-action="instant-like" data-id="${instant.id}">♥ <span>${instant.likes.length}</span></button></article>`;
    }).join("") : `<div class="card empty-state"><strong>No Instants yet.</strong>Share a portrait-oriented image for your circle.</div>`}</section>`;
}
function friendsContent() {
  const friends = (state.user.friends || []).map((id) => person(id)).filter(Boolean);
  const people = state.users.filter((user) => user.id !== state.user.id);
  return `<section class="friends-intro card"><div><div class="section-title">Make your circle a little bigger.</div><div class="page-subheading">Add people on this La Chat server to your friends. Friendship is mutual.</div></div><div class="friends-count"><strong>${friends.length}</strong><span>friends</span></div></section>
    ${friends.length ? `<div class="section-title-row" style="margin-top:22px"><div class="section-title">Your friends</div></div><section class="people-grid">${friends.map((user) => `<article class="person-card card">${avatar(user, "person-avatar")}<div class="person-name">${esc(user.name)}</div><div class="person-handle">${esc(user.email)}</div><div class="person-actions"><button class="button secondary" data-action="view-profile" data-id="${user.id}">Profile</button><button class="button" data-action="message-user" data-id="${user.id}">Message</button></div></article>`).join("")}</section>` : `<div class="card empty-state" style="margin-top:16px"><strong>Your circle is waiting.</strong>Add someone below to make them your first friend.</div>`}
    <div class="section-title-row" style="margin-top:24px"><div class="section-title">Discover people</div><button class="muted-link" data-action="refresh">Refresh</button></div>
    ${people.length ? `<section class="people-grid">${people.map((user) => {
      const isFriend = (state.user.friends || []).includes(user.id);
      return `<article class="person-card card">${avatar(user, "person-avatar")}<div class="person-name">${esc(user.name)}</div><div class="person-handle">${esc(user.email)}</div><div class="person-actions"><button class="button secondary" data-action="view-profile" data-id="${user.id}">Profile</button><button class="button ${isFriend ? "secondary" : ""}" data-action="toggle-friend" data-id="${user.id}">${isFriend ? "✓ Friends" : "+ Add friend"}</button></div></article>`;
    }).join("")}</section>` : `<div class="card empty-state"><strong>It’s just you for now.</strong>Another person can join by creating an account on this server.</div>`}`;
}
function messagesPage() {
  const others = state.users.filter((user) => user.id !== state.user.id);
  if (!state.chatId && others.length) { state.chatId = others[0].id; state.chatKind = "user"; }
  const selected = state.chatKind === "group" ? state.groups.find((group) => group.id === state.chatId) : person(state.chatId);
  const groupButtons = state.groups.map((group) => `<button class="chat-person ${state.chatKind === "group" && group.id === state.chatId ? "active" : ""}" data-action="select-group" data-id="${group.id}"><span class="avatar group-avatar">✦</span><span>${esc(group.name)}</span></button>`).join("");
  const peopleButtons = others.map((user) => `<button class="chat-person ${state.chatKind === "user" && user.id === state.chatId ? "active" : ""}" data-action="select-chat" data-id="${user.id}">${avatar(user)}<span>${esc(user.name)}</span></button>`).join("");
  return `<section class="card chat-layout"><div class="chat-people"><button class="mini-button new-group" data-action="create-group">＋ New group</button><div class="chat-list-label">GROUP CHATS</div>${groupButtons || `<div class="chat-empty">None yet</div>`}<div class="chat-list-label">PEOPLE</div>${peopleButtons || `<div class="chat-empty">No other accounts</div>`}</div>
    <div class="chat-window">${selected ? `<div class="right-heading">${state.chatKind === "group" ? `<span class="avatar group-avatar">✦</span>` : avatar(selected)} <span class="chat-title">${esc(state.chatKind === "group" ? selected.name : selected.name)}</span>${state.chatKind === "group" ? `<span class="group-subtitle">${selected.members.length} members</span>` : ""}<span class="call-actions"><button class="mini-button" data-action="call" data-type="audio" title="Start encrypted voice call">☎</button><button class="mini-button" data-action="call" data-type="video" title="Start encrypted video call">▣</button></span></div>
    <div class="encryption-note">🔒 Calls are end-to-end media encrypted. Only call members can decrypt.</div>
    <div id="chat-messages" class="chat-messages"><div class="empty-state">Loading messages…</div></div><form class="chat-compose" data-form="message"><input class="field" name="text" maxlength="1000" placeholder="Write a message…" aria-label="Write a message"><button class="button" type="submit">Send</button></form>` : `<div class="empty-state"><strong>Your messages</strong>Choose a person or create a group.</div>`}</div></section>
    <p class="page-subheading" style="margin:12px 2px">Media is encrypted on each device before it leaves the browser. Group calls use a peer mesh (up to six participants); network reachability and browser E2EE support vary.</p>`;
}
function assistantPanel() {
  return `<section class="assistant-panel"><div class="assistant-header"><div class="assistant-avatar">SH</div><div><div class="assistant-title">Strad Helper</div><div class="assistant-desc">Local rules assistant · no cloud model</div></div><button class="modal-close" style="margin-left:auto" data-action="assistant-toggle">×</button></div>
    <div class="assistant-messages" id="assistant-messages">${state.assistantMessages.map((message) => `<div class="assistant-message ${message.mine ? "mine" : ""}">${esc(message.text)}</div>`).join("")}</div>
    <form class="assistant-input" data-form="assistant"><input name="text" placeholder="Ask me something…" maxlength="300" aria-label="Ask SH"><button class="mini-button">Send</button></form></section>`;
}
function renderApp() {
  app.classList.remove("hidden");
  if (!state.user) return authScreen();
  themeClass(state.user.theme);
  let pageTitle = "Good to see you";
  let subtitle = "A fresh little corner of the internet.";
  let content = feedHTML();
  if (state.page === "profile") { pageTitle = "Your profile"; subtitle = "Make it feel like you."; content = profileContent(); }
  if (state.page === "instants") { pageTitle = "Instants"; subtitle = "The little things, in full view."; content = instantContent(); }
  if (state.page === "messages") { pageTitle = "Messages"; subtitle = "Just between your people."; content = messagesPage(); }
  if (state.page === "friends") { pageTitle = "Your friends"; subtitle = "A little circle, made by you."; content = friendsContent(); }
  app.innerHTML = shell(pageTitle, subtitle, content);
  if (state.page === "home" && location.hash.startsWith("#post-")) {
    const target = location.hash.slice(1);
    setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
  }
  if (state.page === "messages") {
    loadMessages();
    clearInterval(state.chatTimer);
    state.chatTimer = setInterval(loadMessages, 2500);
  } else clearInterval(state.chatTimer);
  startSignalPolling();
  bindMascot();
}
function bindMascot() {
  const card = document.querySelector("#mascot-card");
  const figure = document.querySelector("#mascot");
  if (card && figure) card.onpointermove = (event) => {
    const rect = card.getBoundingClientRect();
    figure.style.transform = `rotateY(${((event.clientX - rect.left) / rect.width - .5) * 28}deg) rotateX(${(.5 - (event.clientY - rect.top) / rect.height) * 18}deg)`;
  };
}
function navigate(page) {
  state.profileId = null;
  setPage(page);
}
async function logout(callServer = true) {
  if (callServer && state.token) request("/api/auth/logout", { method: "POST" }).catch(() => {});
  sessionStorage.removeItem("la-chat-token");
  state.token = "";
  state.user = null;
  state.page = "home";
  clearInterval(state.chatTimer);
  clearInterval(state.signalTimer);
  cleanupCall();
  closeModal();
  authScreen("login");
}

function imageFromInput(file, callback) {
  if (!file) return;
  if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
    toast("Choose an image under 5 MB.", "error");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => callback(reader.result);
  reader.onerror = () => toast("That image could not be read.", "error");
  reader.readAsDataURL(file);
}
function newPostModal() {
  showModal("Create a post", `<form class="form-stack" data-form="new-post"><textarea class="field" name="text" maxlength="2000" placeholder="What’s on your mind?"></textarea>
    <label class="file-picker">▧ &nbsp; Add a photo <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" name="image"></label><img class="preview-image hidden" alt="Selected image preview"><input type="hidden" name="imageData">
    <div class="modal-actions"><button type="button" class="button secondary" data-action="close-modal">Cancel</button><button class="button">Share post</button></div></form>`);
}
function storyModal() {
  showModal("Share a story", `<form class="form-stack" data-form="new-story"><textarea class="field" name="text" maxlength="400" placeholder="Add a thought to your story…"></textarea>
    <label class="file-picker">◉ &nbsp; Add a photo <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" name="image"></label><img class="preview-image hidden" alt="Selected image preview"><input type="hidden" name="imageData">
    <div class="code-hint">Stories disappear automatically after 24 hours. Save active stories to a profile highlight.</div>
    <div class="modal-actions"><button type="button" class="button secondary" data-action="close-modal">Cancel</button><button class="button">Share story</button></div></form>`);
}
function instantModal() {
  showModal("Create an Instant", `<form class="form-stack" data-form="new-instant"><label><span class="field-label">Caption</span><input class="field" name="caption" maxlength="300" placeholder="A little moment…"></label>
    <label class="file-picker">▣ &nbsp; Choose an image for your Instant <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" name="image"></label><img class="preview-image hidden" alt="Selected image preview"><input type="hidden" name="imageData">
    <div class="code-hint">Instants are image-first vertical moments (video upload is not enabled in this local build).</div>
    <div class="modal-actions"><button type="button" class="button secondary" data-action="close-modal">Cancel</button><button class="button">Publish Instant</button></div></form>`);
}
function editProfileModal() {
  showModal("Edit your profile", `<form class="form-stack" data-form="edit-profile"><label><span class="field-label">Name</span><input class="field" name="name" maxlength="60" required value="${esc(state.user.name)}"></label>
    <label><span class="field-label">About you</span><textarea class="field" name="bio" maxlength="240" placeholder="A little about you…">${esc(state.user.bio || "")}</textarea></label>
    <label><span class="field-label">Location</span><input class="field" name="location" maxlength="60" value="${esc(state.user.location || "")}" placeholder="City, country"></label>
    <label class="file-picker">◉ &nbsp; Change profile picture <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" name="avatarFile"></label><img class="preview-image hidden" alt="Avatar preview"><input type="hidden" name="avatarData">
    <div class="modal-actions"><button type="button" class="button secondary" data-action="close-modal">Cancel</button><button class="button">Save changes</button></div></form>`);
}
function drawAvatarStudio() {
  const canvas = document.querySelector("#avatar-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const { image, zoom, angle, x, y } = state.avatarStudio;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#1b2921";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!image) {
    ctx.fillStyle = "#b8f4d0";
    ctx.font = "700 84px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials(state.user.name), canvas.width / 2, canvas.height / 2);
    return;
  }
  ctx.save();
  ctx.translate(canvas.width / 2 + x, canvas.height / 2 + y);
  ctx.rotate(angle * Math.PI / 180);
  const cover = Math.max(canvas.width / image.width, canvas.height / image.height) * zoom;
  ctx.drawImage(image, -image.width * cover / 2, -image.height * cover / 2, image.width * cover, image.height * cover);
  ctx.restore();
}
function avatarStudioModal() {
  state.avatarStudio = { image: null, zoom: 1, angle: 0, x: 0, y: 0 };
  if (state.user.avatar) {
    const image = new Image();
    image.onload = () => { state.avatarStudio.image = image; drawAvatarStudio(); };
    image.src = state.user.avatar;
  }
  showModal("Avatar Studio", `<form class="form-stack" data-form="avatar-studio">
    <div class="studio-layout"><div class="studio-preview"><canvas id="avatar-canvas" width="320" height="320" aria-label="Avatar crop preview"></canvas><div class="studio-tip">Drag to reposition · square crop</div></div>
      <div class="studio-tools"><label class="file-picker studio-upload">Choose a photo<input type="file" name="studioImage" accept="image/png,image/jpeg,image/webp,image/gif"></label>
        <label class="studio-slider"><span>Zoom</span><input id="avatar-zoom" type="range" min="1" max="3" step="0.05" value="1"></label>
        <div class="studio-rotate"><button class="button secondary" type="button" data-action="avatar-rotate" data-angle="-90">↶ Rotate</button><button class="button secondary" type="button" data-action="avatar-rotate" data-angle="90">Rotate ↷</button></div>
        <div class="code-hint">The saved square crop is used across your profile, posts, stories, and friend lists.</div></div></div>
      <div class="modal-actions"><button type="button" class="button secondary" data-action="close-modal">Cancel</button><button class="button">Save avatar</button></div></form>`, { wide: true });
  drawAvatarStudio();
}
function deleteAccountModal() {
  showModal("Permanently delete your account", `<form class="form-stack" data-form="delete-account">
    <div class="delete-warning">This permanently removes your account, posts, stories, Instants, messages, comments, likes, friend links, and active sessions. This cannot be undone.</div>
    <label><span class="field-label">Your current password</span><input class="field" type="password" name="password" autocomplete="current-password" required></label>
    <label><span class="field-label">Type DELETE to confirm</span><input class="field" name="confirmation" autocomplete="off" required></label>
    <div class="auth-error" role="status"></div>
    <div class="modal-actions"><button type="button" class="button secondary" data-action="close-modal">Keep my account</button><button class="button danger">Delete permanently</button></div>
  </form>`);
}
function createGroupModal() {
  const people = state.users.filter((user) => user.id !== state.user.id);
  if (people.length < 1) return toast("A group needs at least one other person on this server.", "error");
  showModal("Start a group chat", `<form class="form-stack" data-form="create-group">
    <label><span class="field-label">Group name</span><input class="field" name="name" maxlength="50" placeholder="The usual crew" required></label>
    <div class="field-label">Choose up to five other members</div>
    <div class="group-picker">${people.map((user) => `<label class="group-picker-person">${avatar(user)}<span>${esc(user.name)}</span><input type="checkbox" name="members" value="${user.id}"></label>`).join("")}</div>
    <div class="code-hint">Group voice and video use encrypted peer-to-peer connections; up to six people total.</div>
    <div class="auth-error" role="status"></div>
    <div class="modal-actions"><button type="button" class="button secondary" data-action="close-modal">Cancel</button><button class="button">Create group</button></div>
  </form>`);
}
function settingsModal() {
  const chosen = state.user.theme || "dark";
  showModal("Your look & feel", `<div class="code-hint">Choose a built-in theme, then tune the accent colors. Your choice is saved to your local profile.</div>
    <div class="theme-grid" style="margin-top:14px">${themes.map((theme) => `<button class="theme-choice ${chosen === theme.id ? "selected" : ""}" data-action="choose-theme" data-theme="${theme.id}"><span class="theme-swatch">${theme.colors.map((color) => `<i style="background:${color}"></i>`).join("")}</span><strong>${theme.name}</strong><small>${theme.note}</small></button>`).join("")}</div>
    <div class="color-row"><label class="color-control">Action accent<input type="color" id="green-color" value="${state.user.colors?.green || "#55e5a1"}"></label><label class="color-control">Status accent<input type="color" id="red-color" value="${state.user.colors?.red || "#ff5b67"}"></label></div>
    <div class="modal-actions"><button type="button" class="button secondary" data-action="close-modal">Done</button><button class="button" data-action="save-colors">Save colors</button></div>`);
}
function viewProfile(userId) {
  const user = person(userId);
  if (!user) return toast("That profile is not available.", "error");
  const posts = state.posts.filter((post) => post.userId === userId);
  showModal(userId === state.user.id ? "Your profile" : user.name, `<div class="profile-top">${avatar(user)}<div><div class="post-author" style="font-size:15px">${esc(user.name)}</div><div class="post-time">${esc(user.email)}</div></div></div>
    <div class="profile-bio">${esc(user.bio || "No bio yet.")}${user.location ? `<br>⌖ ${esc(user.location)}` : ""}</div>
    <div class="profile-stats"><span><strong>${posts.length}</strong> posts</span><span><strong>${user.highlights?.length || 0}</strong> highlights</span></div>
    <div class="highlight-row">${(user.highlights || []).map((highlight) => `<div class="highlight"><div class="highlight-circle">✦</div>${esc(highlight.name)}</div>`).join("")}</div>
    ${userId !== state.user.id ? `<div class="modal-actions">${(state.user.friends || []).includes(user.id) ? `<button class="button secondary" data-action="toggle-friend" data-id="${user.id}">✓ Friends · remove</button>` : `<button class="button secondary" data-action="toggle-friend" data-id="${user.id}">＋ Add friend</button>`}<button class="button secondary" data-action="message-user" data-id="${user.id}">✉ Message</button><button class="button" data-action="close-modal">Done</button></div>` : ""}`);
}
function viewStory(userId) {
  const stories = state.stories.filter((story) => story.userId === userId);
  const user = person(userId);
  if (!stories.length) return toast("No active stories to view.");
  let index = 0;
  const draw = () => {
    const story = stories[index];
    showModal(`${esc(user?.name || "Story")} · ${index + 1}/${stories.length}`, `<div style="text-align:center">${story.image ? `<img src="${story.image}" alt="Story" style="max-width:100%;max-height:55vh;border-radius:12px">` : ""}
      <p class="post-text">${esc(story.text)}</p><div class="post-time">${timeAgo(story.createdAt)}</div></div>
      <div class="modal-actions">${userId === state.user.id ? `<button class="button secondary" data-action="highlight-story" data-id="${story.id}">☆ Save to highlight</button>` : ""}
      ${stories.length > 1 ? `<button class="button secondary" data-action="story-next">${index + 1 < stories.length ? "Next →" : "Start over"}</button>` : ""}<button class="button" data-action="close-modal">Done</button></div>`);
    modalRoot.querySelector('[data-action="story-next"]')?.addEventListener("click", () => { index = (index + 1) % stories.length; draw(); });
  };
  draw();
}
function addHighlightModal(storyId = "") {
  const active = state.stories.filter((story) => story.userId === state.user.id);
  if (!active.length) return toast("Share a story first; active stories can be saved here.");
  showModal("Save a story to highlights", `<form class="form-stack" data-form="highlight"><label><span class="field-label">Highlight name</span><input class="field" name="name" maxlength="30" placeholder="My moments" required></label>
    <label><span class="field-label">Story</span><select class="field" name="storyId">${active.map((story) => `<option value="${story.id}" ${story.id === storyId ? "selected" : ""}>${esc(story.text || "Photo story")} · ${timeAgo(story.createdAt)}</option>`).join("")}</select></label>
    <div class="modal-actions"><button type="button" class="button secondary" data-action="close-modal">Cancel</button><button class="button">Save highlight</button></div></form>`);
}
function chatModal() {
  state.page = "messages";
  renderApp();
}
async function loadMessages() {
  const box = document.querySelector("#chat-messages");
  if (!box || !state.chatId) return;
  try {
    const query = state.chatKind === "group"
      ? `groupId=${encodeURIComponent(state.chatId)}`
      : `with=${encodeURIComponent(state.chatId)}`;
    const messages = await request(`/api/messages?${query}`);
    if (!document.querySelector("#chat-messages")) return;
    box.innerHTML = messages.length ? [...messages].reverse().map((message) => `<div class="message ${message.from === state.user.id ? "mine" : ""}">${state.chatKind === "group" && message.from !== state.user.id ? `<strong>${esc(person(message.from)?.name || "Someone")}</strong><br>` : ""}${esc(message.text)}<div class="message-time">${timeAgo(message.createdAt)}</div></div>`).join("") : `<div class="empty-state">Say hello to ${esc(state.chatKind === "group" ? state.groups.find((group) => group.id === state.chatId)?.name || "your group" : person(state.chatId)?.name || "your person")}.</div>`;
    box.scrollTop = box.scrollHeight;
  } catch (error) { toast(error.message, "error"); }
}
function cleanupCall() {
  for (const peer of state.call?.peers.values() || []) {
    peer.pc.close();
    peer.workers.forEach((worker) => worker.terminate());
  }
  state.call?.peers.clear();
  state.call = null;
  state.callId = null;
  if (state.localStream) state.localStream.getTracks().forEach((track) => track.stop());
  state.localStream = null;
  state.remoteAudio?.remove();
  state.remoteAudio = null;
}
async function signal(to, type, value, call = state.call) {
  await postJSON("/api/calls/signal", {
    to, type, signal: value, callType: call.type, callId: call.id, groupId: call.groupId || "",
  });
}
function supportsEncryptedMedia() {
  return typeof RTCRtpScriptTransform === "function" && typeof Worker === "function" &&
    typeof RTCRtpSender !== "undefined" && "transform" in RTCRtpSender.prototype &&
    typeof RTCRtpReceiver !== "undefined" && "transform" in RTCRtpReceiver.prototype;
}
function attachMediaTransform(endpoint, operation, peer, keyBytes) {
  if (!("transform" in endpoint)) throw new Error("This browser cannot run the required end-to-end media encryption.");
  const worker = new Worker("/call-crypto-worker.js");
  peer.workers.push(worker);
  endpoint.transform = new RTCRtpScriptTransform(worker, {
    operation, rawKey: keyBytes ? keyBytes.slice().buffer : null,
  });
}
function broadcastCallKey(call, peer) {
  if (!call.keyBytes || peer.keySent || peer.channel?.readyState !== "open") return;
  const payload = JSON.stringify({ type: "key", key: btoa(String.fromCharCode(...call.keyBytes)) });
  peer.channel.send(payload);
  peer.keySent = true;
}
function installCallKey(call, encodedKey, sourcePeer) {
  const rawKey = Uint8Array.from(atob(encodedKey), (char) => char.charCodeAt(0));
  if (rawKey.byteLength !== 32) throw new Error("The encrypted call key is invalid.");
  call.keyBytes = rawKey;
  for (const peer of call.peers.values()) {
    for (const worker of peer.workers) worker.postMessage({ type: "key", rawKey: rawKey.slice().buffer });
    if (peer !== sourcePeer) broadcastCallKey(call, peer);
  }
}
function setupPeer(targetId, call, isOfferer) {
  if (call.peers.has(targetId)) return call.peers.get(targetId);
  const pc = new RTCPeerConnection({ iceServers: [] });
  const peer = { pc, workers: [], channel: null, targetId, keySent: false };
  call.peers.set(targetId, peer);
  pc.onicecandidate = (event) => {
    if (event.candidate) signal(targetId, "candidate", event.candidate.toJSON(), call).catch((error) => toast(error.message, "error"));
  };
  pc.ontrack = (event) => {
    if (!event.receiver.transform) attachMediaTransform(event.receiver, "decrypt", peer, call.keyBytes);
    const media = document.querySelector("#call-media");
    if (!media) return;
    const video = document.createElement(event.track.kind === "video" ? "video" : "audio");
    video.dataset.callPeer = targetId;
    video.autoplay = true;
    video.playsInline = true;
    video.srcObject = event.streams[0];
    if (event.track.kind === "video") video.className = "call-video";
    else video.className = "hidden";
    media.append(video);
  };
  const configureChannel = (channel) => {
    peer.channel = channel;
    channel.onopen = () => broadcastCallKey(call, peer);
    channel.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === "key" && typeof message.key === "string") installCallKey(call, message.key, peer);
      } catch (error) { console.warn("Rejected malformed encrypted-call key message", error); }
    };
  };
  if (isOfferer) configureChannel(pc.createDataChannel("la-chat-e2ee"));
  else pc.ondatachannel = (event) => configureChannel(event.channel);
  if (state.localStream) state.localStream.getTracks().forEach((track) => pc.addTrack(track, state.localStream));
  configureMediaTransforms(pc, peer, call);
  return peer;
}
function configureMediaTransforms(pc, peer, call) {
  for (const transceiver of pc.getTransceivers()) {
    if (transceiver.sender.track && !transceiver.sender.transform) attachMediaTransform(transceiver.sender, "encrypt", peer, call.keyBytes);
    if (!transceiver.receiver.transform) attachMediaTransform(transceiver.receiver, "decrypt", peer, call.keyBytes);
  }
}
async function offerPeer(targetId, call) {
  const peer = setupPeer(targetId, call, true);
  const offer = await peer.pc.createOffer();
  await peer.pc.setLocalDescription(offer);
  await signal(targetId, "offer", peer.pc.localDescription.toJSON(), call);
}
async function startCall(type) {
  if (state.call) return toast("End the current call before starting another.", "error");
  if (!supportsEncryptedMedia()) return toast("This browser does not support La Chat's required encrypted media transforms. Use a current Chromium-based browser.", "error");
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) return toast("WebRTC is not available. Calls require localhost or HTTPS and camera/microphone permission.", "error");
  const groupId = state.chatKind === "group" ? state.chatId : "";
  const recipients = groupId ? state.groups.find((group) => group.id === groupId)?.members.filter((id) => id !== state.user.id) || [] : [state.chatId];
  if (!recipients.length || recipients.some((id) => !person(id))) return toast("Choose a valid person or group first.", "error");
  try {
    cleanupCall();
    const rawKey = crypto.getRandomValues(new Uint8Array(32));
    state.call = { id: crypto.randomUUID(), groupId, type, keyBytes: rawKey, peers: new Map(), pending: new Map() };
    state.callId = state.call.id;
    state.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: type === "video" });
    for (const recipient of recipients) await offerPeer(recipient, state.call);
    showCallModal(`Calling ${groupId ? state.groups.find((group) => group.id === groupId).name : person(recipients[0]).name}…`);
  } catch (error) {
    cleanupCall();
    toast(error.message || "Could not start the encrypted call.", "error");
  }
}
function showCallModal(title) {
  showModal("🔒 Encrypted call", `<div class="empty-state"><strong>${esc(title)}</strong>Media is encrypted on-device. The signaling server does not receive the call key.</div><div class="call-grid" id="call-media"></div><div class="modal-actions"><button class="button danger" data-action="hangup">End call</button></div>`, { wide: true });
}
function startSignalPolling() {
  clearInterval(state.signalTimer);
  if (!state.token) return;
  const poll = async () => {
    try {
      const signals = await request("/api/calls/signals");
      state.signalWarning = false;
      for (const item of signals) await receiveSignal(item);
    } catch (error) {
      if (!state.signalWarning) {
        console.warn("Call signalling is temporarily unavailable:", error);
        toast("Call signalling is temporarily unavailable; retrying.", "error");
        state.signalWarning = true;
      }
    }
  };
  poll();
  state.signalTimer = setInterval(poll, 1200);
}
async function receiveSignal(item) {
  if (item.type === "hangup") {
    if (state.call?.id === item.callId) { cleanupCall(); closeModal(); toast("Call ended."); }
    return;
  }
  if (item.type === "leave") {
    if (state.call?.id === item.callId) {
      const peer = state.call.peers.get(item.from);
      if (peer) {
        peer.pc.close();
        peer.workers.forEach((worker) => worker.terminate());
        state.call.peers.delete(item.from);
      }
      document.querySelectorAll(`[data-call-peer="${CSS.escape(item.from)}"]`).forEach((node) => node.remove());
      if (!state.call.peers.size) { cleanupCall(); closeModal(); }
    }
    return;
  }
  if (item.type === "decline") {
    if (state.call?.id === item.callId) {
      const peer = state.call.peers.get(item.from);
      if (peer) {
        peer.pc.close();
        peer.workers.forEach((worker) => worker.terminate());
        state.call.peers.delete(item.from);
      }
      toast(`${person(item.from)?.name || "Someone"} declined the call.`);
    }
    return;
  }
  if (item.type === "join" && state.call?.id === item.callId && state.call.groupId) {
    if (state.localStream && !state.call.peers.has(item.from)) await offerPeer(item.from, state.call);
    return;
  }
  if (item.type === "offer") {
    if (state.call && state.call.id !== item.callId) return;
    if (!state.call) {
      state.call = { id: item.callId, groupId: item.groupId || "", type: item.callType || "audio", keyBytes: null, peers: new Map(), pending: new Map() };
      state.call.isJoiner = !!item.groupId;
      state.call.joinNotified = false;
      state.callId = item.callId;
      state.pendingOfferFrom = item.from;
      state.call.pending.set(item.from, item.signal);
      showModal(`Incoming encrypted ${state.call.type} call`, `<div class="empty-state"><strong>${esc(person(item.from)?.name || "Someone")} is calling.</strong>Accept only if you recognize the caller. Media is end-to-end encrypted on each device.</div><div class="modal-actions"><button class="button danger" data-action="decline-call" data-id="${item.from}">Decline</button><button class="button" data-action="accept-call" data-id="${item.from}">Accept</button></div>`);
      return;
    }
    state.call.pending.set(item.from, item.signal);
    if (state.localStream) await answerOffer(item.from, state.call);
    return;
  }
  if (!state.call || state.call.id !== item.callId) {
    if (item.type === "candidate") {
      state.orphanCandidates ||= new Map();
      const key = `${item.callId}:${item.from}`;
      const queued = state.orphanCandidates.get(key) || [];
      queued.push(item.signal);
      state.orphanCandidates.set(key, queued);
    }
    return;
  }
  const peer = state.call.peers.get(item.from);
  if (item.type === "answer" && peer) {
    await peer.pc.setRemoteDescription(item.signal);
    await flushCandidates(state.call, item.from);
  }
  if (item.type === "candidate" && peer) {
    if (peer.pc.remoteDescription) {
      try { await peer.pc.addIceCandidate(item.signal); } catch (error) { console.warn("Could not add ICE candidate", error); }
    } else queueCandidate(state.call, item.from, item.signal);
  } else if (item.type === "candidate") {
    queueCandidate(state.call, item.from, item.signal);
  }
}
function queueCandidate(call, from, candidate) {
  const pending = call.pending.get(`candidates:${from}`) || [];
  pending.push(candidate);
  call.pending.set(`candidates:${from}`, pending);
}
async function flushCandidates(call, from) {
  const peer = call.peers.get(from);
  if (!peer?.pc.remoteDescription) return;
  const candidates = call.pending.get(`candidates:${from}`) || [];
  for (const candidate of candidates) {
    try { await peer.pc.addIceCandidate(candidate); } catch (error) { console.warn("Could not add ICE candidate", error); }
  }
  call.pending.delete(`candidates:${from}`);
  const orphanKey = `${call.id}:${from}`;
  const orphaned = state.orphanCandidates?.get(orphanKey) || [];
  for (const candidate of orphaned) {
    try { await peer.pc.addIceCandidate(candidate); } catch (error) { console.warn("Could not add ICE candidate", error); }
  }
  state.orphanCandidates?.delete(orphanKey);
}
async function answerOffer(from, call) {
  const peer = setupPeer(from, call, false);
  const offer = call.pending.get(from);
  if (!offer) return;
  await peer.pc.setRemoteDescription(offer);
  await flushCandidates(call, from);
  configureMediaTransforms(peer.pc, peer, call);
  const answer = await peer.pc.createAnswer();
  await peer.pc.setLocalDescription(answer);
  await signal(from, "answer", peer.pc.localDescription.toJSON(), call);
  call.pending.delete(from);
  if (call.groupId && call.isJoiner && !call.joinNotified) {
    await signal("", "join", { joined: state.user.id }, call);
    call.joinNotified = true;
  }
  if (modalRoot.querySelector(".modal") && state.pendingOfferFrom === from) showCallModal(`Connected · ${call.groupId ? state.groups.find((group) => group.id === call.groupId)?.name || "group call" : person(from)?.name || "call"}`);
}
async function acceptCall(from) {
  try {
    if (!state.call) throw new Error("This call is no longer available.");
    state.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: state.call.type === "video" });
    await answerOffer(from, state.call);
  } catch (error) { cleanupCall(); toast(error.message || "Could not accept encrypted call.", "error"); }
}
async function hangup() {
  const call = state.call;
  if (call) {
    if (call.groupId) {
      await Promise.all([...call.peers.keys()].map((to) => signal(to, "leave", { ended: true }, call).catch(() => {})));
    } else {
      await Promise.all([...call.peers.keys()].map((to) => signal(to, "hangup", { ended: true }, call).catch(() => {})));
    }
  }
  cleanupCall();
  closeModal();
}
function shReply(text) {
  const query = text.toLowerCase();
  if (/^(hi|hello|hey|howdy)\b/.test(query)) return "Hey there! What are you curious about? I can explain posting, themes, stories, messages, or account help.";
  if (/post|photo|image|feed/.test(query)) return "To post: choose ＋ Post or “What’s on your mind?” in Home. Add text, optionally choose a photo, then Share post. Your feed is newest first.";
  if (/theme|color|colour|dark|light|bubble|slick/.test(query)) return "Open My profile, then Themes & colors. Pick Dark, Light, Bubble, or Slick, adjust the two accent colors, and save.";
  if (/password|reset|forgot|login|log in|code|otp|email/.test(query)) return "On the login screen, choose “Forgot password?” and request a local one-time code. The code is displayed in this demo because no mail service is connected. Sign-in also uses a one-time code.";
  if (/story|highlight/.test(query)) return "Share a Story from Home. It expires after 24 hours. To keep it, open your story and choose “Save to highlight”, or use Add from story on your profile.";
  if (/instant|reel|video/.test(query)) return "Instants are image-first, full-screen vertical posts. Open Instants and choose + Instant. Video uploads aren't enabled in this local build.";
  if (/message|chat|call|audio|video/.test(query)) return "Open Messages to chat or create a group (up to six people). Phone/video buttons start browser calls with AES-GCM encoded-media encryption on supported browsers. Allow microphone/camera permission; a direct network path may be required.";
  if (/profile|account|name|bio|avatar/.test(query)) return "Open My profile and choose Edit profile to change your name, bio, or location. Click your avatar to open Avatar Studio and upload, crop, zoom, and rotate a profile image.";
  if (/like|comment|share|repost/.test(query)) return "Every feed post has Like, Comment, Repost, and Share actions. Likes and reposts toggle; comments and counts are stored locally.";
  if (/help|what can you do|who are you/.test(query)) return "I’m SH (Strad Helper), a small rule-based helper running in this browser. I can answer common La Chat how-to questions, but I’m not a general AI model and can’t browse, access private information, or perform actions for you.";
  return "I’m a lightweight local helper, so I may not know that one yet. Try asking about posts, stories, themes, password reset, messages, or your profile.";
}
function addAssistantMessage(text, mine = false) {
  state.assistantMessages.push({ text, mine });
  state.assistantMessages = state.assistantMessages.slice(-30);
  const box = document.querySelector("#assistant-messages");
  if (box) {
    box.innerHTML = state.assistantMessages.map((message) => `<div class="assistant-message ${message.mine ? "mine" : ""}">${esc(message.text)}</div>`).join("");
    box.scrollTop = box.scrollHeight;
  }
}
function fileInputChange(input) {
  const form = input.closest("form");
  const file = input.files?.[0];
  imageFromInput(file, (data) => {
    const hidden = form.querySelector('[name="imageData"],[name="avatarData"]');
    hidden.value = data;
    const preview = form.querySelector(".preview-image");
    preview.src = data;
    preview.classList.remove("hidden");
  });
}

document.addEventListener("click", async (event) => {
  const control = event.target.closest("[data-action]");
  if (!control) {
    if (event.target.classList.contains("modal-backdrop")) closeModal();
    return;
  }
  const action = control.dataset.action;
  try {
    if (action === "auth-tab") authScreen(control.dataset.view);
    if (action === "forgot") authScreen("forgot");
    if (action === "back-login") authScreen("login");
    if (action === "navigate") navigate(control.dataset.page);
    if (action === "avatar-studio") avatarStudioModal();
    if (action === "avatar-rotate") {
      state.avatarStudio.angle = (state.avatarStudio.angle + Number(control.dataset.angle)) % 360;
      drawAvatarStudio();
    }
    if (action === "create-group") createGroupModal();
    if (action === "new-post") newPostModal();
    if (action === "add-story") storyModal();
    if (action === "add-instant") instantModal();
    if (action === "edit-profile") editProfileModal();
    if (action === "delete-account") deleteAccountModal();
    if (action === "settings") settingsModal();
    if (action === "close-modal") closeModal();
    if (action === "logout") await logout();
    if (action === "refresh") { await refreshData(); renderApp(); toast("Everything is up to date.", "success"); }
    if (action === "view-profile") viewProfile(control.dataset.id);
    if (action === "toggle-friend") {
      const result = await postJSON(`/api/friends/${control.dataset.id}`, {});
      state.user.friends = result.friends;
      state.users = await request("/api/users");
      const friendName = person(control.dataset.id)?.name || "Your person";
      if (modalRoot.querySelector(".modal")) viewProfile(control.dataset.id);
      else renderApp();
      toast(result.isFriend ? `You and ${friendName} are friends now.` : `${friendName} was removed from your friends.`, "success");
    }
    if (action === "open-chat") { state.page = "messages"; renderApp(); }
    if (action === "message-user") { state.chatId = control.dataset.id; state.chatKind = "user"; closeModal(); state.page = "messages"; renderApp(); }
    if (action === "select-chat") { state.chatId = control.dataset.id; state.chatKind = "user"; renderApp(); }
    if (action === "select-group") { state.chatId = control.dataset.id; state.chatKind = "group"; renderApp(); }
    if (action === "view-story") viewStory(control.dataset.id);
    if (action === "add-highlight") addHighlightModal();
    if (action === "highlight-story") addHighlightModal(control.dataset.id);
    if (action === "assistant-toggle") { state.assistantOpen = !state.assistantOpen; renderApp(); }
    if (action === "comment-focus") {
      document.querySelector(`.comment-form[data-id="${CSS.escape(control.dataset.id)}"] input`)?.focus();
    }
    if (action === "post-action") {
      const post = await postJSON(`/api/posts/${control.dataset.id}/${control.dataset.type}`, {});
      state.posts = state.posts.map((entry) => entry.id === post.id ? post : entry);
      renderApp();
      if (control.dataset.type === "share") {
        const shareText = `${location.origin}/#post-${post.id}`;
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(shareText).catch(() => {});
        toast("Post shared — link copied if clipboard access is available.", "success");
      } else if (control.dataset.type === "repost") toast("Repost added to your circle.", "success");
    }
    if (action === "instant-like") {
      const instant = await postJSON(`/api/instants/${control.dataset.id}/like`, {});
      state.instants = state.instants.map((entry) => entry.id === instant.id ? instant : entry);
      renderApp();
    }
    if (action === "choose-theme") {
      state.user = await request("/api/me", { method: "PATCH", body: JSON.stringify({ theme: control.dataset.theme }) });
      themeClass(state.user.theme);
      settingsModal();
    }
    if (action === "save-colors") {
      const colors = { green: document.querySelector("#green-color").value, red: document.querySelector("#red-color").value };
      state.user = await request("/api/me", { method: "PATCH", body: JSON.stringify({ colors }) });
      themeClass(state.user.theme);
      settingsModal();
      toast("Your colors are saved.", "success");
    }
    if (action === "call") await startCall(control.dataset.type);
    if (action === "accept-call") await acceptCall(state.pendingOfferFrom);
    if (action === "decline-call") { if (state.call) { await signal(control.dataset.id, "decline", { declined: true }, state.call); cleanupCall(); closeModal(); } }
    if (action === "hangup") await hangup();
  } catch (error) {
    toast(error.message || "That action could not be completed.", "error");
  }
});

document.addEventListener("change", (event) => {
  if (event.target.matches('input[type="file"]') && event.target.name === "studioImage") {
    imageFromInput(event.target.files?.[0], (data) => {
      const image = new Image();
      image.onload = () => { state.avatarStudio.image = image; state.avatarStudio.x = 0; state.avatarStudio.y = 0; drawAvatarStudio(); };
      image.onerror = () => toast("That image could not be opened.", "error");
      image.src = data;
    });
  } else if (event.target.matches('input[type="file"]')) fileInputChange(event.target);
});

document.addEventListener("input", (event) => {
  if (event.target.id === "search-input") {
    const suggestions = document.querySelector("#suggestions");
    if (suggestions) suggestions.innerHTML = suggestionsHTML(event.target.value);
  }
  if (event.target.id === "avatar-zoom") {
    state.avatarStudio.zoom = Number(event.target.value);
    drawAvatarStudio();
  }
});

document.addEventListener("pointerdown", (event) => {
  if (event.target.id !== "avatar-canvas") return;
  event.target.setPointerCapture(event.pointerId);
  state.avatarStudio.drag = { x: event.clientX, y: event.clientY };
});
document.addEventListener("pointermove", (event) => {
  const canvas = document.querySelector("#avatar-canvas");
  if (!canvas || !state.avatarStudio.drag) return;
  const rect = canvas.getBoundingClientRect();
  const scale = canvas.width / rect.width;
  state.avatarStudio.x += (event.clientX - state.avatarStudio.drag.x) * scale;
  state.avatarStudio.y += (event.clientY - state.avatarStudio.drag.y) * scale;
  state.avatarStudio.drag = { x: event.clientX, y: event.clientY };
  drawAvatarStudio();
});
document.addEventListener("pointerup", () => { state.avatarStudio.drag = null; });

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!form.matches("form")) return;
  event.preventDefault();
  const data = new FormData(form);
  const values = Object.fromEntries(data.entries());
  const submit = form.querySelector('[type="submit"],button:not([type])');
  if (submit) submit.disabled = true;
  const errorBox = form.querySelector(".auth-error");
  if (errorBox) errorBox.textContent = "";
  try {
    if (form.id === "auth-form") {
      const view = state.authView;
      if (view === "signup") {
        await postJSON("/api/auth/signup", { name: values.name, email: values.email, password: values.password });
        state.authCodeEmail = values.email.toLowerCase();
        authScreen("login");
        toast("Account created. Log in to verify your email code.", "success");
      } else if (view === "login") {
        const result = await postJSON("/api/auth/login", { email: values.email, password: values.password });
        state.authCodeEmail = values.email.toLowerCase();
        state.lastAuthCode = result.code;
        authScreen("verify", result.code, result.email);
      } else if (view === "verify") {
        const result = await postJSON("/api/auth/verify", { email: state.authCodeEmail, code: values.code });
        state.token = result.token;
        sessionStorage.setItem("la-chat-token", result.token);
        state.user = result.user;
        await refreshData();
        state.page = "home";
        renderApp();
      } else if (view === "forgot") {
        const result = await postJSON("/api/auth/reset/request", { email: values.email });
        state.authCodeEmail = values.email.toLowerCase();
        state.lastResetCode = result.code;
        authScreen("reset", result.code, result.email);
      } else if (view === "reset") {
        state.resetCode = values.code;
        authScreen("reset-code", null, state.authCodeEmail);
      } else if (view === "reset-code") {
        await postJSON("/api/auth/reset/complete", { email: state.authCodeEmail, code: state.resetCode, password: values.password });
        authScreen("login");
        toast("Password updated. Sign in with your new password.", "success");
      }
    } else if (form.dataset.form === "new-post") {
      const post = await postJSON("/api/posts", { text: values.text, image: values.imageData });
      state.posts.unshift(post);
      closeModal();
      renderApp();
      toast("Your post is live.", "success");
    } else if (form.dataset.form === "new-story") {
      await postJSON("/api/stories", { text: values.text, image: values.imageData });
      state.stories = await request("/api/stories");
      closeModal();
      renderApp();
      toast("Story shared. It will be here for 24 hours.", "success");
    } else if (form.dataset.form === "new-instant") {
      const instant = await postJSON("/api/instants", { caption: values.caption, image: values.imageData });
      state.instants.unshift(instant);
      closeModal();
      state.page = "instants";
      renderApp();
      toast("Your Instant is live.", "success");
    } else if (form.dataset.form === "edit-profile") {
      state.user = await request("/api/me", { method: "PATCH", body: JSON.stringify({
        name: values.name, bio: values.bio, location: values.location,
        ...(values.avatarData ? { avatar: values.avatarData } : {}),
      }) });
      closeModal();
      renderApp();
      toast("Profile updated.", "success");
    } else if (form.dataset.form === "avatar-studio") {
      const canvas = document.querySelector("#avatar-canvas");
      if (!canvas) throw new Error("Avatar preview is not available.");
      const avatarData = canvas.toDataURL("image/jpeg", 0.9);
      state.user = await request("/api/me", { method: "PATCH", body: JSON.stringify({ avatar: avatarData }) });
      state.users = state.users.map((user) => user.id === state.user.id ? state.user : user);
      closeModal();
      renderApp();
      toast("Your avatar has been saved across your profile.", "success");
    } else if (form.dataset.form === "delete-account") {
      await postJSON("/api/account/delete", { password: values.password, confirmation: values.confirmation });
      await logout(false);
      toast("Your account and associated data have been permanently removed.", "success");
    } else if (form.dataset.form === "highlight") {
      await postJSON("/api/highlights", { name: values.name, storyId: values.storyId });
      await refreshData();
      closeModal();
      renderApp();
      toast("Added to your highlights.", "success");
    } else if (form.dataset.form === "comment") {
      const post = await postJSON(`/api/posts/${form.dataset.id}/comment`, { text: values.text });
      state.posts = state.posts.map((entry) => entry.id === post.id ? post : entry);
      renderApp();
    } else if (form.dataset.form === "message") {
      await postJSON("/api/messages", state.chatKind === "group"
        ? { groupId: state.chatId, text: values.text }
        : { to: state.chatId, text: values.text });
      form.reset();
      await loadMessages();
    } else if (form.dataset.form === "create-group") {
      const memberIds = data.getAll("members");
      const group = await postJSON("/api/groups", { name: values.name, members: memberIds });
      state.groups = await request("/api/groups");
      state.chatKind = "group";
      state.chatId = group.id;
      closeModal();
      state.page = "messages";
      renderApp();
      toast("Group chat created.", "success");
    } else if (form.dataset.form === "assistant") {
      const text = String(values.text || "").trim();
      if (!text) return;
      addAssistantMessage(text, true);
      form.reset();
      setTimeout(() => addAssistantMessage(shReply(text)), 220);
    }
  } catch (error) {
    if (errorBox) errorBox.textContent = error.message;
    else toast(error.message || "That action could not be completed.", "error");
  } finally {
    if (submit?.isConnected) submit.disabled = false;
  }
});

const loading = document.querySelector("#loading");
const loadingMark = document.querySelector("#loading-mark");
let dragStart = null;
let rotation = 0;
loadingMark.addEventListener("pointerdown", (event) => {
  dragStart = { x: event.clientX, y: event.clientY, rotation };
  loadingMark.setPointerCapture(event.pointerId);
});
loadingMark.addEventListener("pointermove", (event) => {
  if (!dragStart) return;
  rotation = dragStart.rotation + (event.clientX - dragStart.x) * .8;
  loadingMark.style.transform = `rotateY(${rotation}deg) rotateX(${(event.clientY - dragStart.y) * -.5}deg)`;
});
loadingMark.addEventListener("pointerup", () => { dragStart = null; });

async function start() {
  await new Promise((resolve) => setTimeout(resolve, 2100));
  loading.classList.add("done");
  setTimeout(() => loading.remove(), 750);
  if (state.token) {
    try { await refreshData(); renderApp(); }
    catch { sessionStorage.removeItem("la-chat-token"); state.token = ""; authScreen("login"); }
  } else authScreen("login");
}
start();
