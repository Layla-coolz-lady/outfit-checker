const STORAGE_KEY = "clothing-decks";
const IMAGE_GALLERY_KEY = "clothing-image-gallery";
const GALLERY_SORT_KEY = "clothing-image-gallery-sort";
const FAVORITE_HEART_COLOR_KEY = "favorite-heart-color";
const FAVORITE_HEART_COLOR_LOCKED_KEY = "favorite-heart-color-locked";
const PENDING_IMAGE_SELECTION_KEY = "clothing-pending-image-selection";
const PENDING_IMAGE_TARGET_KEY = "clothing-pending-image-target";
const IMAGE_DATABASE_NAME = "the-closet-images";
const IMAGE_STORE_NAME = "images";
const MAX_FIRESTORE_IMAGE_DATA_URL_LENGTH = 850000;
const MAX_FIRESTORE_IMAGE_DIMENSION = 1600;
const TAGS_KEY = "clothing-item-tags";
const TAG_GROUPS_KEY = "clothing-item-tag-groups";
const OUTFIT_BOARD_KEY = "clothing-outfit-board";
const FAVORITE_OUTFITS_KEY = "clothing-favorite-outfits";
const CLOSET_VIEW_KEY = "clothing-view-mode";
const COLOR_THEME_KEY = "clothing-color-theme";
const DEFAULT_COLOR_THEME = "light";
let deckNames = ["shirts", "pants", "shoes"];
let menuButton = document.getElementById("menu-button");
let sidebarBackdrop = document.getElementById("sidebar-backdrop");
let sidebar = document.getElementById("sidebar");
let sidebarClose = document.getElementById("sidebar-close");
let menuFavorites = document.getElementById("menu-favorites");
let menuGallery = document.getElementById("menu-gallery");
let menuOutfit = document.getElementById("menu-outfit");
const defaultDecks = {
  shirts: [
    { src: "https://images.unsplash.com/photo-1598033129183-c4f50c736f10?auto=format&fit=crop&w=480&q=80", name: "T-shirt" },
    { src: "https://images.unsplash.com/photo-1596755389378-c31d21fd1273?auto=format&fit=crop&w=480&q=80", name: "Button-up" }
  ],
  pants: [
    { src: "https://images.unsplash.com/photo-1542272604-787c3835535d?auto=format&fit=crop&w=480&q=80", name: "Jeans" },
    { src: "https://images.unsplash.com/photo-1594633312681-425c7b97ccd1?auto=format&fit=crop&w=480&q=80", name: "Shorts" }
  ],
  shoes: [
    { src: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=480&q=80", name: "Sneakers" },
    { src: "https://images.unsplash.com/photo-1543163521-1bf539c55dd2?auto=format&fit=crop&w=480&q=80", name: "Boots" }
  ]
};

function cloneDefaultDecks() {
  return Object.keys(defaultDecks).reduce((copy, deckName) => {
    copy[deckName] = defaultDecks[deckName].map((item) => typeof item === "object" ? { ...item } : item);
    return copy;
  }, {});
}

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBsNtfY6sloF7j56UlhfWfsYpFU1zrEdXA",
  authDomain: "outfit-maker-coolzlady.firebaseapp.com",
  databaseURL: "https://outfit-maker-coolzlady-default-rtdb.firebaseio.com",
  projectId: "outfit-maker-coolzlady",
  messagingSenderId: "24828460460",
  appId: "1:24828460460:web:f98027fced77d0af410e09"
};

// Detect iOS (iPhone/iPad) to replace platform emoji with colorable SVGs
function isIos() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || navigator.vendor || window.opera || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.maxTouchPoints && navigator.maxTouchPoints > 1 && /MacIntel/.test(navigator.platform));
}

function isTouchDevice() {
  if (typeof window === 'undefined') return false;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0 || navigator.msMaxTouchPoints > 0;
}

function getOutfitMakerInstructions() {
  return isTouchDevice()
    ? 'Tap an item to inspect it. Drag to move it.'
    : 'Left click to inspect an item. Right click and drag to move it.';
}

function heartSvg() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
}

let collapsedDecks = { shirts: false, pants: false, shoes: false };
let currentPage = "closet";
let firebaseApp = null;
let firebaseAuth = null;
let firebaseDb = null;
let currentGoogleUser = null;
let accountProfileImageId = "";
let cloudSyncTimer = null;
let cloudSyncPromise = Promise.resolve();
let cloudSyncPendingCount = 0;
let cloudSyncStatusMessage = "";
const cloudUploadedImageIds = new Set();

function getFirebaseReady() {
  if (!window.firebase || !window.firebase.apps || typeof window.firebase.initializeApp !== "function") {
    return false;
  }

  if (!firebaseApp) {
    const config = FIREBASE_CONFIG || {};
    if (!config.projectId || config.projectId.includes("YOUR_PROJECT") || config.projectId === "YOUR_PROJECT_ID") {
      return false;
    }

    firebaseApp = window.firebase.initializeApp(config);
    firebaseAuth = window.firebase.auth();
    firebaseDb = window.firebase.firestore();

    if (firebaseAuth && typeof firebaseAuth.setPersistence === "function") {
      firebaseAuth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL).catch((error) => {
        console.error("Could not set auth persistence:", error);
      });
    }

    if (firebaseAuth && typeof firebaseAuth.onAuthStateChanged === "function") {
      firebaseAuth.onAuthStateChanged((user) => {
        if (currentGoogleUser?.uid !== user?.uid) {
          accountProfileImageId = "";
        }
        currentGoogleUser = user;
        updateGoogleAuthUi();
        if (user) {
          loadGoogleCloudState().catch((error) => {
            console.error("Could not load closet data from Google account:", error);
            cloudSyncStatusMessage = `Could not load account data: ${error.message || "Check your connection and Firestore rules."}`;
            updateGoogleAuthUi();
          });
        } else {
          resetClosetStateToDefault();
        }
      });
    }
  }

  return Boolean(firebaseApp);
}

function scheduleGoogleCloudSync() {
  if (!currentGoogleUser || !firebaseDb) {
    return;
  }

  cloudSyncStatusMessage = "Unsaved changes; syncing shortly…";
  updateGoogleAuthUi();

  if (cloudSyncTimer) {
    clearTimeout(cloudSyncTimer);
  }

  cloudSyncTimer = setTimeout(async () => {
    cloudSyncTimer = null;
    try {
      await saveGoogleCloudState();
      cloudSyncStatusMessage = "Changes saved to your account.";
    } catch (error) {
      console.error("Could not sync closet data to Google account:", error);
      cloudSyncStatusMessage = `Save failed: ${error.message || "Check your connection and Firestore rules."}`;
    }
    updateGoogleAuthUi();
  }, 350);
}

function saveGoogleCloudState() {
  if (!currentGoogleUser || !firebaseDb) {
    return Promise.reject(new Error("Sign in before saving to your account."));
  }

  const user = currentGoogleUser;
  const database = firebaseDb;
  const payload = {
    decks,
    deckNames,
    collapsedDecks,
    tags: closetTags,
    tagGroups: closetTagGroups,
    outfitBoardItems,
    favoriteOutfits,
    favoriteHeartColor: loadFavoriteHeartColor(),
    favoriteHeartColorLocked: isFavoriteHeartColorLocked(),
    galleryImages: loadGallery(),
    profilePicture: accountProfileImageId ? { imageId: accountProfileImageId } : null,
    updatedAt: new Date().toISOString()
  };
  const firestorePayload = removeUndefinedValues(payload);

  const savePromise = cloudSyncPromise.catch(() => {}).then(async () => {
    if (currentGoogleUser?.uid !== user.uid) {
      throw new Error("Your account changed before the save could complete.");
    }
    await Promise.all([...collectImageIds(firestorePayload)].map((imageId) => uploadImageToCloud(imageId, user.uid)));
    if (currentGoogleUser?.uid !== user.uid) {
      throw new Error("Your account changed before the save could complete.");
    }
    await database.collection("closet-sync").doc(user.uid).set(firestorePayload);
  });
  cloudSyncPromise = savePromise;
  cloudSyncPendingCount += 1;
  updateGoogleAuthUi();
  return savePromise.finally(() => {
    cloudSyncPendingCount = Math.max(0, cloudSyncPendingCount - 1);
    updateGoogleAuthUi();
  });
}

function removeUndefinedValues(value) {
  if (Array.isArray(value)) {
    return Array.from(value, (entry) => entry === undefined ? null : removeUndefinedValues(entry));
  }

  if (value && typeof value === "object") {
    return Object.keys(value).reduce((sanitized, key) => {
      if (value[key] !== undefined) {
        sanitized[key] = removeUndefinedValues(value[key]);
      }
      return sanitized;
    }, {});
  }

  return value;
}

function collectImageIds(value, imageIds = new Set()) {
  if (!value || typeof value !== "object") {
    return imageIds;
  }

  if (Array.isArray(value)) {
    value.forEach((entry) => collectImageIds(entry, imageIds));
    return imageIds;
  }

  if (typeof value.imageId === "string") {
    imageIds.add(value.imageId);
  }
  Object.values(value).forEach((entry) => collectImageIds(entry, imageIds));
  return imageIds;
}

function getCloudImageDocument(userId, imageId) {
  if (!firebaseDb) {
    throw new Error("Firestore is not available.");
  }
  return firebaseDb.collection("closet-sync").doc(userId).collection("images").doc(imageId);
}

async function uploadImageToCloud(imageId, userId = currentGoogleUser?.uid) {
  if (!userId) {
    return;
  }
  if (currentGoogleUser?.uid !== userId) {
    throw new Error("Your account changed before the image could sync.");
  }

  const cacheKey = `${userId}:${imageId}`;
  if (cloudUploadedImageIds.has(cacheKey)) {
    return;
  }

  const imageData = await getLocalStoredImage(imageId);
  if (!imageData) {
    return;
  }

  const compressedImageData = await compressImageDataUrl(imageData);
  if (compressedImageData !== imageData) {
    await setStoredImage(imageId, compressedImageData);
  }
  await getCloudImageDocument(userId, imageId).set({ dataUrl: compressedImageData });
  cloudUploadedImageIds.add(cacheKey);
}

async function deleteCloudImage(imageId) {
  const userId = currentGoogleUser?.uid;
  if (!userId || !firebaseDb) {
    return;
  }

  await getCloudImageDocument(userId, imageId).delete();
  cloudUploadedImageIds.delete(`${userId}:${imageId}`);
}

async function deleteAllCloudImages(userId) {
  if (!firebaseDb) {
    return;
  }
  if (currentGoogleUser?.uid !== userId) {
    throw new Error("Your account changed before the photos could be deleted.");
  }

  const imageCollection = firebaseDb.collection("closet-sync").doc(userId).collection("images");
  const snapshot = await imageCollection.get();
  for (let offset = 0; offset < snapshot.docs.length; offset += 500) {
    if (currentGoogleUser?.uid !== userId) {
      throw new Error("Your account changed before the photos could be deleted.");
    }
    const batch = firebaseDb.batch();
    snapshot.docs.slice(offset, offset + 500).forEach((imageDocument) => {
      batch.delete(imageDocument.ref);
    });
    await batch.commit();
  }

  for (const cacheKey of cloudUploadedImageIds) {
    if (cacheKey.startsWith(`${userId}:`)) {
      cloudUploadedImageIds.delete(cacheKey);
    }
  }
}

async function loadGoogleCloudState() {
  if (!currentGoogleUser || !firebaseDb) {
    return;
  }

  const doc = await firebaseDb.collection("closet-sync").doc(currentGoogleUser.uid).get();
  if (!doc.exists) {
    await saveGoogleCloudState();
    return;
  }

  const data = doc.data() || {};
  accountProfileImageId = typeof data.profilePicture?.imageId === "string" ? data.profilePicture.imageId : "";
  const nextDecks = data.decks && typeof data.decks === "object" ? data.decks : cloneDefaultDecks();
  const nextDeckNames = Array.isArray(data.deckNames) ? data.deckNames.filter((name) => typeof name === "string" && name in nextDecks) : Object.keys(nextDecks);

  decks = { ...cloneDefaultDecks(), ...nextDecks };
  deckNames = nextDeckNames.length ? nextDeckNames : Object.keys(decks);

  if (data.collapsedDecks && typeof data.collapsedDecks === "object") {
    collapsedDecks = Object.keys(data.collapsedDecks).reduce((acc, key) => {
      acc[key] = Boolean(data.collapsedDecks[key]);
      return acc;
    }, {});
  }

  if (Array.isArray(data.tags)) {
    closetTags = data.tags.filter((tag) => typeof tag === "string" && tag.trim());
  }
  if (Array.isArray(data.tagGroups)) {
    try {
      closetTagGroups = data.tagGroups.map((g) => ({
        id: typeof g.id === 'string' ? g.id : crypto.randomUUID(),
        name: typeof g.name === 'string' ? g.name : 'Group',
        tags: Array.isArray(g.tags) ? g.tags.filter((t) => typeof t === 'string') : [],
        collapsed: Boolean(g.collapsed)
      }));
    } catch (e) {
      closetTagGroups = [];
    }
  }

  if (Array.isArray(data.outfitBoardItems)) {
    outfitBoardItems = data.outfitBoardItems;
  }

  if (Array.isArray(data.favoriteOutfits)) {
    favoriteOutfits = data.favoriteOutfits;
  }

  if (typeof data.favoriteHeartColorLocked === "boolean") {
    saveFavoriteHeartColorLocked(data.favoriteHeartColorLocked);
  }
  if (typeof data.favoriteHeartColor === "string") {
    saveFavoriteHeartColor(data.favoriteHeartColor);
  }
  applyFavoriteHeartColor();

  if (Array.isArray(data.galleryImages)) {
    replaceGallery(data.galleryImages);
  }

  saveDecks();
  saveTags();
  saveOutfitBoard();
  saveFavoriteOutfits();
  renderDecks();
  updateGoogleAuthUi();
  if (document.body && document.querySelector(".favorites-page")) {
    showFavoritesPage();
  }
}

function updateGoogleAuthUi() {
  const loginButton = document.getElementById("google-login-button");
  const logoutButton = document.getElementById("google-logout-button");
  const saveAccountButton = document.getElementById("save-account-button");
  const syncStatus = document.getElementById("account-sync-status");
  const authSigninShell = document.getElementById("auth-signin-shell");
  const authProfileShell = document.getElementById("auth-profile-shell");
  const profileImage = document.getElementById("google-profile-image");
  const profileButton = document.getElementById("google-profile-button");
  const accountPageProfileImage = document.getElementById("account-profile-image");

  [profileImage, accountPageProfileImage].filter(Boolean).forEach(setAccountProfileImage);

  const isConfigured = getFirebaseReady();

  if (!authSigninShell || !authProfileShell) {
    return;
  }

  if (!isConfigured) {
    authSigninShell.classList.remove("hidden");
    authProfileShell.classList.add("hidden");
    if (loginButton) {
      loginButton.disabled = true;
      loginButton.textContent = "Google sync not ready";
    }
    if (logoutButton) logoutButton.classList.add("hidden");
    if (saveAccountButton) {
      saveAccountButton.disabled = true;
      saveAccountButton.textContent = "Google sync not ready";
    }
    return;
  }

  if (saveAccountButton) {
    saveAccountButton.disabled = !currentGoogleUser || cloudSyncPendingCount > 0;
    saveAccountButton.textContent = cloudSyncPendingCount > 0
      ? "Saving…"
      : currentGoogleUser
        ? "Save to account"
        : "Sign in to save";
  }
  if (syncStatus) {
    syncStatus.textContent = cloudSyncStatusMessage;
  }

  if (currentGoogleUser) {
    authSigninShell.classList.add("hidden");
    authProfileShell.classList.remove("hidden");
    if (profileButton) {
      profileButton.title = currentGoogleUser.displayName || currentGoogleUser.email || "Google account";
    }
    if (logoutButton) logoutButton.classList.remove("hidden");
  } else {
    authSigninShell.classList.remove("hidden");
    authProfileShell.classList.add("hidden");
    if (loginButton) {
      loginButton.disabled = false;
      loginButton.textContent = "Sign in with Google";
    }
    if (logoutButton) logoutButton.classList.add("hidden");
  }
}

function setAccountProfileImage(image) {
  const googlePhotoUrl = currentGoogleUser?.photoURL || "https://www.google.com/s2/favicons?sz=64&domain=google.com";
  image.src = googlePhotoUrl;
  image.alt = currentGoogleUser?.displayName || currentGoogleUser?.email || "Profile picture";

  const imageId = accountProfileImageId;
  if (!imageId) {
    return;
  }

  getStoredImage(imageId).then((imageData) => {
    if (!imageData) {
      throw new Error("The saved profile picture could not be found.");
    }
    if (image.isConnected && accountProfileImageId === imageId) {
      image.src = imageData;
    }
  }).catch((error) => {
    if (accountProfileImageId === imageId) {
      console.error("Could not load saved profile picture:", error);
    }
  });
}

async function forceSaveToAccount() {
  if (!currentGoogleUser || !firebaseDb) {
    cloudSyncStatusMessage = "Sign in before saving to an account.";
    updateGoogleAuthUi();
    return;
  }

  if (cloudSyncTimer) {
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
  }

  cloudSyncStatusMessage = "Saving changes to your account…";
  updateGoogleAuthUi();
  try {
    await saveGoogleCloudState();
    cloudSyncStatusMessage = "Saved to your account.";
  } catch (error) {
    console.error("Could not save closet data to Google account:", error);
    cloudSyncStatusMessage = `Save failed: ${error.message || "Check your connection and Firestore rules."}`;
  }
  updateGoogleAuthUi();
}

async function signInWithGoogle() {
  if (!getFirebaseReady()) {
    alert("Add your Firebase config values to FIREBASE_CONFIG in app.js to enable Google sign-in.");
    return;
  }

  const provider = new window.firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const result = await firebaseAuth.signInWithPopup(provider);
    currentGoogleUser = result?.user || null;
    updateGoogleAuthUi();
    if (currentGoogleUser) {
      await loadGoogleCloudState();
      window.location.reload();
    }
  } catch (error) {
    console.error("Google popup sign-in error:", error);
    const errorText = error && (error.code || error.message)
      ? `Google sign-in failed (${error.code || "unknown code"}): ${error.message || "Please try again."}`
      : "Google sign-in failed. Please try again, or check the Firebase project configuration.";
    alert(errorText);
  }
}

async function signOutOfGoogle() {
  if (!firebaseAuth) {
    resetClosetStateToDefault();
    showMainPage();
    renderDecks();
    return;
  }

  try {
    await clearAllLocalImageData();
    resetClosetStateToDefault();
    await firebaseAuth.signOut();
    currentGoogleUser = null;
    updateGoogleAuthUi();
    showMainPage();
    renderDecks();
    window.location.reload();
  } catch (error) {
    console.error("Google sign-out error:", error);
    currentGoogleUser = null;
    resetClosetStateToDefault();
    updateGoogleAuthUi();
    showMainPage();
    renderDecks();
    window.location.reload();
  }
}

function hideCurrentPageSidebarOption() {
  const menuIdByPage = {
    favorites: "menu-favorites",
    outfits: "menu-outfits",
    gallery: "menu-gallery",
    "outfit-maker": "menu-outfit"
  };
  const menuId = menuIdByPage[currentPage];
  if (!menuId) return;
  const currentPageMenu = document.getElementById(menuId);
  if (!currentPageMenu) return;
  currentPageMenu.classList.add("hidden");
  currentPageMenu.setAttribute("aria-hidden", "true");
}

function addAuthControls() {
  hideCurrentPageSidebarOption();
  const existingRoot = document.getElementById("auth-root");
  if (existingRoot) {
    updateGoogleAuthUi();
    return;
  }

  const sidebarNav = document.querySelector("#sidebar .sidebar-nav");
  const authRoot = document.createElement("div");
  authRoot.id = "auth-root";
  authRoot.className = "auth-root sidebar-auth";
  authRoot.innerHTML = `
    <div id="auth-signin-shell" class="auth-signin-shell">
      <button id="google-login-button" type="button" class="sidebar-item auth-signin-button">Sign in with Google</button>
    </div>
    <div id="auth-profile-shell" class="auth-profile-shell hidden">
      <div class="sidebar-profile" tabindex="0">
        <button id="google-profile-button" type="button" class="sidebar-profile-button" aria-label="Account page">
          <img id="google-profile-image" class="sidebar-profile-image" src="" alt="Profile" />
        </button>
        <div class="sidebar-profile-menu">
          <button id="google-logout-button" type="button" class="sidebar-item logout-menu-button">Sign out</button>
        </div>
      </div>
    </div>
    <div class="account-sync-menu">
      <button id="save-account-button" type="button" class="account-save-button">Save to account</button>
      <p id="account-sync-status" class="account-sync-status" aria-live="polite"></p>
    </div>
  `;

  if (sidebarNav) {
    sidebarNav.appendChild(authRoot);
  } else {
    document.body.appendChild(authRoot);
  }

  document.getElementById("google-login-button")?.addEventListener("click", signInWithGoogle);
  document.getElementById("save-account-button")?.addEventListener("click", forceSaveToAccount);
  document.getElementById("google-logout-button")?.addEventListener("click", signOutOfGoogle);
  document.getElementById("google-profile-button")?.addEventListener("click", showAccountPage);
  updateGoogleAuthUi();
}

function withGoogleAuthControls(renderCallback) {
  document.body.innerHTML = "";
  renderCallback();
  addAuthControls();
}

async function clearAllLocalImageData() {
  const database = await openImageDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE_NAME, "readwrite");
    const request = transaction.objectStore(IMAGE_STORE_NAME).clear();
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error || new Error("Could not clear image storage."));
  });
}

function resetClosetStateToDefault() {
  decks = cloneDefaultDecks();
  deckNames = ["shirts", "pants", "shoes"];
  collapsedDecks = { shirts: false, pants: false, shoes: false };
  accountProfileImageId = "";
  closetTags = [];
  closetTagGroups = [];
  outfitBoardItems = [];
  favoriteOutfits = [];
  closetSearchQuery = "";
  favoritesSearchQuery = "";
  closetTagFilters.clear();
  favoritesTagFilters.clear();
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(IMAGE_GALLERY_KEY);
  localStorage.removeItem(TAGS_KEY);
  localStorage.removeItem(TAG_GROUPS_KEY);
  localStorage.removeItem(OUTFIT_BOARD_KEY);
  localStorage.removeItem(FAVORITE_OUTFITS_KEY);
  localStorage.removeItem(PENDING_IMAGE_SELECTION_KEY);
  localStorage.removeItem(PENDING_IMAGE_TARGET_KEY);
  saveFavoriteHeartColor("#d43d4a");
  applyFavoriteHeartColor();
}

function isImageUrl(value) {
  return /^https?:\/\//i.test(value);
}

function isDataUrl(value) {
  return /^data:image\//i.test(value);
}

function isImageEntry(value) {
  return typeof value === "object" && value !== null && (typeof value.src === "string" || typeof value.imageId === "string");
}

let imageDatabasePromise = null;

function openImageDatabase() {
  if (imageDatabasePromise) {
    return imageDatabasePromise;
  }

  imageDatabasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(IMAGE_DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(IMAGE_STORE_NAME)) {
        request.result.createObjectStore(IMAGE_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return imageDatabasePromise;
}

async function compressImageDataUrl(dataUrl) {
  if (typeof dataUrl !== "string" || !isDataUrl(dataUrl)) {
    throw new Error("The image data is not a valid data URL.");
  }
  if (dataUrl.length <= MAX_FIRESTORE_IMAGE_DATA_URL_LENGTH) {
    return dataUrl;
  }

  const image = new Image();
  image.decoding = "async";
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error("The image could not be loaded for compression."));
    image.src = dataUrl;
  });

  let scale = Math.min(1, MAX_FIRESTORE_IMAGE_DIMENSION / image.width, MAX_FIRESTORE_IMAGE_DIMENSION / image.height);
  const qualityLevels = [0.86, 0.78, 0.7, 0.62, 0.54, 0.46];
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("The browser could not prepare the image for Firestore.");
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    for (const quality of qualityLevels) {
      const compressedDataUrl = canvas.toDataURL("image/webp", quality);
      if (compressedDataUrl.length <= MAX_FIRESTORE_IMAGE_DATA_URL_LENGTH) {
        return compressedDataUrl;
      }
    }
    scale *= 0.8;
  }

  throw new Error("This image is too large to fit in a Firestore document after compression.");
}

async function setStoredImage(imageId, dataUrl) {
  const database = await openImageDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE_NAME, "readwrite");
    transaction.objectStore(IMAGE_STORE_NAME).put(dataUrl, imageId);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

async function storeImageData(dataUrl) {
  const imageId = crypto.randomUUID();
  await setStoredImage(imageId, await compressImageDataUrl(dataUrl));
  return imageId;
}

async function getLocalStoredImage(imageId) {
  const database = await openImageDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE_NAME, "readonly");
    const request = transaction.objectStore(IMAGE_STORE_NAME).get(imageId);
    request.onsuccess = () => resolve(request.result || "");
    request.onerror = () => reject(request.error);
  });
}

async function getStoredImage(imageId) {
  const localImage = await getLocalStoredImage(imageId);
  if (localImage) {
    return localImage;
  }

  const userId = currentGoogleUser?.uid;
  if (!userId || !firebaseDb) {
    return "";
  }
  const imageDocument = await getCloudImageDocument(userId, imageId).get();
  if (!imageDocument.exists) {
    return "";
  }
  const imageData = imageDocument.data()?.dataUrl;
  if (typeof imageData !== "string" || !isDataUrl(imageData)) {
    throw new Error("The saved Firestore image is missing valid image data.");
  }
  return imageData;
}

async function deleteStoredImage(imageId) {
  if (!imageId) return;
  const database = await openImageDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE_NAME, "readwrite");
    transaction.objectStore(IMAGE_STORE_NAME).delete(imageId);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

async function getImageSource(item) {
  if (typeof item === "string") {
    return isImageUrl(item) || isDataUrl(item) ? item : "";
  }
  if (item && typeof item.src === "string") {
    return isImageUrl(item.src) || isDataUrl(item.src) ? item.src : "";
  }
  if (item && typeof item.imageId === "string") {
    return getStoredImage(item.imageId);
  }
  return "";
}

function imageEntriesMatch(first, second) {
  if (!first || !second) return false;
  return (first.imageId && first.imageId === second.imageId) || (first.src && first.src === second.src);
}

function getGalleryImageLinks(galleryImage) {
  const links = [];
  deckNames.forEach((deckName) => {
    decks[deckName].forEach((item, index) => {
      if (isImageEntry(item) && imageEntriesMatch(item, galleryImage)) links.push({ deckName, index, slot: "primary", name: getItemLabel(item) || "Unnamed item" });
      if (isImageEntry(item) && item.secondImage && imageEntriesMatch(item.secondImage, galleryImage)) links.push({ deckName, index, slot: "secondary", name: getItemLabel(item) || "Unnamed item" });
    });
  });
  return links;
}

function hydrateStoredImage(image, item) {
  getImageSource(item)
    .then((src) => {
      if (src) image.src = src;
    })
    .catch((error) => console.error("Could not load image:", error));
}

function matchesImageReference(candidate, reference) {
  if (!candidate || !reference) {
    return false;
  }

  const candidateId = typeof candidate === "object" && typeof candidate.imageId === "string" ? candidate.imageId : "";
  const referenceId = typeof reference === "object" && typeof reference.imageId === "string" ? reference.imageId : "";
  if (candidateId && referenceId) {
    return candidateId === referenceId;
  }

  const candidateSource = typeof candidate === "string" ? candidate : candidate.src;
  const referenceSource = typeof reference === "string" ? reference : reference.src;
  return typeof candidateSource === "string" && candidateSource === referenceSource;
}

function cloneImageReference(entry, newImageId) {
  if (typeof entry === "string") {
    return { imageId: newImageId, name: "", favorite: false };
  }

  if (!entry || typeof entry !== "object") {
    return entry;
  }

  const { src, ...rest } = entry;
  return { ...rest, imageId: newImageId };
}

async function applyImageTransformsToDataUrl(source, adjustments = {}) {
  const rotationSteps = Number.isInteger(adjustments.rotation) ? ((adjustments.rotation % 360 + 360) % 360) : 0;
  const flipHorizontal = Boolean(adjustments.flipHorizontal);
  const flipVertical = Boolean(adjustments.flipVertical);

  const image = new Image();
  image.decoding = "async";
  image.crossOrigin = "anonymous";

  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error("The image could not be loaded for editing."));
    image.src = source;
  });

  const canvas = document.createElement("canvas");
  const shouldRotate = rotationSteps % 90 === 0 ? rotationSteps : 0;
  const isPortrait = shouldRotate % 180 !== 0;
  const width = isPortrait ? image.height : image.width;
  const height = isPortrait ? image.width : image.height;
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  context.clearRect(0, 0, width, height);
  context.translate(width / 2, height / 2);
  context.rotate((shouldRotate * Math.PI) / 180);
  context.scale(flipHorizontal ? -1 : 1, flipVertical ? -1 : 1);
  context.drawImage(image, -image.width / 2, -image.height / 2);

  return canvas.toDataURL("image/png");
}

function updateGalleryImageReferences(originalImage, updatedImageId) {
  const normalizedOriginal = typeof originalImage === "string" ? originalImage : normalizeGalleryImage(originalImage) || originalImage;
  const originalSource = typeof normalizedOriginal === "string" ? normalizedOriginal : normalizedOriginal?.src || "";

  const gallery = loadGallery();
  const nextGallery = gallery.map((galleryImage) => {
    if (!matchesImageReference(galleryImage, normalizedOriginal)) {
      return galleryImage;
    }

    const normalizedEntry = normalizeGalleryImage(galleryImage) || {};
    return {
      ...normalizedEntry,
      imageId: updatedImageId,
      src: undefined,
      lastEditedAt: Date.now()
    };
  });
  replaceGallery(nextGallery);

  for (const deckName of Object.keys(decks)) {
    decks[deckName] = decks[deckName].map((item) => {
      if (typeof item === "string") {
        if (item === originalSource) {
          return { imageId: updatedImageId, name: "", favorite: false };
        }
        return item;
      }

      if (!isImageEntry(item)) {
        return item;
      }

      if (matchesImageReference(item, normalizedOriginal)) {
        const { src, ...rest } = item;
        return { ...rest, imageId: updatedImageId };
      }

      if (item.secondImage && matchesImageReference(item.secondImage, normalizedOriginal)) {
        return {
          ...item,
          secondImage: cloneImageReference(item.secondImage, updatedImageId)
        };
      }

      return item;
    });
  }

  saveDecks();
}

async function openImageEditModal(galleryImage) {
  const displaySource = typeof galleryImage === "string"
    ? galleryImage
    : (galleryImage && typeof galleryImage.src === "string" ? galleryImage.src : await getImageSource(galleryImage));

  if (!displaySource) {
    alert("This image could not be loaded for editing.");
    return;
  }

  const modal = document.createElement("div");
  modal.className = "modal image-edit-modal";
  modal.innerHTML = `
    <div class="modal-content image-edit-content">
      <h2>Edit image</h2>
      <div class="image-edit-preview-shell">
        <img class="image-edit-preview" alt="Image preview" src="${escapeHtmlAttribute(displaySource)}" />
      </div>
      <div class="image-edit-controls" aria-label="Image tools">
        <button type="button" class="image-edit-button" data-action="rotate-left">↺ Rotate left</button>
        <button type="button" class="image-edit-button" data-action="rotate-right">↻ Rotate right</button>
        <button type="button" class="image-edit-button" data-action="flip-horizontal">⇄ Flip</button>
        <button type="button" class="image-edit-button" data-action="flip-vertical">⇅ Flip upside down</button>
      </div>
      <div class="modal-actions image-edit-actions">
        <button type="button" class="image-edit-cancel">Cancel</button>
        <button type="button" class="danger image-edit-save">Save edit</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const preview = modal.querySelector(".image-edit-preview");
  const saveButton = modal.querySelector(".image-edit-save");
  const cancelButton = modal.querySelector(".image-edit-cancel");
  const imageButtons = modal.querySelectorAll(".image-edit-button");
  const state = { rotation: 0, flipHorizontal: false, flipVertical: false };

  const updatePreview = async () => {
    try {
      const transformed = await applyImageTransformsToDataUrl(displaySource, state);
      preview.src = transformed;
    } catch (error) {
      console.error("Could not render transformed preview:", error);
      preview.src = displaySource;
    }
  };

  imageButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.action;
      if (action === "rotate-left") state.rotation = (state.rotation - 90 + 360) % 360;
      if (action === "rotate-right") state.rotation = (state.rotation + 90) % 360;
      if (action === "flip-horizontal") state.flipHorizontal = !state.flipHorizontal;
      if (action === "flip-vertical") state.flipVertical = !state.flipVertical;
      updatePreview();
    });
  });

  cancelButton.addEventListener("click", () => modal.remove());
  modal.addEventListener("click", (event) => {
    if (event.target === modal) {
      modal.remove();
    }
  });

  saveButton.addEventListener("click", async () => {
    try {
      const transformedDataUrl = await applyImageTransformsToDataUrl(displaySource, state);
      const newImageId = await storeImageData(transformedDataUrl);
      updateGalleryImageReferences(galleryImage, newImageId);
      modal.remove();
      showImagesPage();
    } catch (error) {
      console.error("Could not save edited image:", error);
      alert("This image cannot be edited because it is blocked or too large to process. Try a different image or upload a smaller one.");
    }
  });
}

function addImageInteractions(image, primaryImage, secondImage) {
  let clickTimer = null;
  let showingSecondImage = false;

  image.addEventListener("click", () => {
    if (clickTimer) {
      clearTimeout(clickTimer);
    }
    clickTimer = setTimeout(async () => {
      clickTimer = null;
      const displayedImage = showingSecondImage && secondImage ? secondImage : primaryImage;
      const alternateImage = showingSecondImage ? primaryImage : secondImage;
      const [source, alternateSource] = await Promise.all([
        getImageSource(displayedImage),
        alternateImage ? getImageSource(alternateImage) : Promise.resolve("")
      ]);
      if (source) openViewer(source, alternateSource);
    }, 250);
  });

  if (secondImage) {
    image.classList.add("has-second-image");
    image.title = "Double-click to switch photos";
    image.addEventListener("dblclick", async () => {
      if (clickTimer) {
        clearTimeout(clickTimer);
        clickTimer = null;
      }
      showingSecondImage = !showingSecondImage;
      touchGalleryImage(showingSecondImage ? secondImage : primaryImage, 0);
      const source = await getImageSource(showingSecondImage ? secondImage : primaryImage);
      if (source) image.src = source;
    });
  }
}

function escapeHtmlAttribute(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function isTextObject(value) {
  return typeof value === "object" && value !== null && typeof value.text === "string";
}

function getItemLabel(item) {
  if (isTextObject(item)) {
    return item.text;
  }

  if (isImageEntry(item)) {
    return item.name || "";
  }

  if (typeof item === "string") {
    return item;
  }

  return "";
}

function formatCategoryName(deckName) {
  return deckName
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function renameCategoryInMemory(currentName, requestedName) {
  const nextName = requestedName.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");

  if (!currentName || !decks[currentName] || !nextName || nextName === currentName) {
    return nextName === currentName;
  }

  if (decks[nextName] || deckNames.includes(nextName)) {
    return false;
  }

  decks[nextName] = decks[currentName];
  delete decks[currentName];
  collapsedDecks[nextName] = Boolean(collapsedDecks[currentName]);
  delete collapsedDecks[currentName];
  deckNames[deckNames.indexOf(currentName)] = nextName;
  return true;
}

function isItemFavorite(item) {
  return typeof item === "object" && item !== null && Boolean(item.favorite);
}

function setItemFavorite(item, favorite) {
  if (isImageEntry(item)) {
    return { ...item, favorite };
  }

  if (isImageUrl(item) || isDataUrl(item)) {
    return { src: item, name: "", favorite };
  }

  if (typeof item === "string") {
    return { text: item, favorite };
  }

  if (typeof item === "object" && item !== null) {
    return { ...item, favorite };
  }

  return item;
}

function itemMatchesSearch(item, searchQuery, searchType = "contains") {
  const label = getItemLabel(item).trim().toLowerCase();
  const query = searchQuery.trim().toLowerCase();
  return searchType === "starts-with" ? label.startsWith(query) : label.includes(query);
}

function getTagFilterState(selectedTags, tag) {
  if (selectedTags instanceof Map) {
    return selectedTags.get(tag) || "normal";
  }
  return selectedTags.has(tag) ? "include" : "normal";
}

function getTagFilterButtonLabel(selectedTags) {
  return selectedTags.size ? `Filter (${selectedTags.size})` : "Filter";
}

function itemMatchesTags(item, selectedTags) {
  const itemTagSet = new Set(item?.tags || []);

  if (selectedTags instanceof Map) {
    const includeTags = [];
    const excludeTags = [];

    for (const [tag, state] of selectedTags.entries()) {
      if (state === "include") {
        includeTags.push(tag);
      } else if (state === "exclude") {
        excludeTags.push(tag);
      }
    }

    if (includeTags.length && includeTags.some((tag) => !itemTagSet.has(tag))) {
      return false;
    }

    if (excludeTags.some((tag) => itemTagSet.has(tag))) {
      return false;
    }

    return true;
  }

  return [...selectedTags].every((tag) => itemTagSet.has(tag));
}

function bindTagFilter(buttonId, panelId, selectedTags, onChange) {
  const button = document.getElementById(buttonId);
  const panel = document.getElementById(panelId);
  if (!button || !panel) return;

  const render = () => {
    panel.replaceChildren();
    if (!closetTags.length && !closetTagGroups.length) {
      panel.textContent = "Create tags from the Tags button first.";
      return;
    }

    // Render groups first
    closetTagGroups.forEach((group) => {
      const groupWrapper = document.createElement('div');
      groupWrapper.className = 'tag-filter-group';

      const header = document.createElement('div');
      header.className = 'tag-filter-group-header';

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'tag-filter-group-toggle';
      toggle.textContent = group.collapsed ? '▸' : '▾';
      toggle.addEventListener('click', () => { group.collapsed = !group.collapsed; saveTagGroups(); render(); });

      const title = document.createElement('span');
      title.className = 'tag-filter-group-title';
      title.textContent = group.name;

      header.append(toggle, title);
      groupWrapper.appendChild(header);

      const chips = document.createElement('div');
      chips.className = 'tag-filter-group-chips';
      if (!group.collapsed) {
        group.tags.forEach((tag) => {
          const tagButton = document.createElement('button');
          tagButton.type = 'button';
          tagButton.className = 'tag-filter-chip';
          const state = getTagFilterState(selectedTags, tag);
          tagButton.classList.toggle('include', state === 'include');
          tagButton.classList.toggle('exclude', state === 'exclude');
          tagButton.textContent = state === 'exclude' ? `- ${tag}` : state === 'include' ? `+ ${tag}` : tag;
          tagButton.title = state === 'include' ? 'Included in search' : state === 'exclude' ? 'Excluded from results' : 'Not filtering by tag';
          tagButton.addEventListener('click', () => {
            const currentState = getTagFilterState(selectedTags, tag);
            const nextState = currentState === 'include' ? 'exclude' : currentState === 'exclude' ? 'normal' : 'include';
            if (nextState === 'normal') selectedTags.delete?.(tag); else selectedTags.set(tag, nextState);
            button.textContent = getTagFilterButtonLabel(selectedTags);
            onChange();
            render();
          });
          chips.appendChild(tagButton);
        });
      }

      groupWrapper.appendChild(chips);
      panel.appendChild(groupWrapper);
    });

    // Render ungrouped tags
    const ungrouped = closetTags.filter((t) => !closetTagGroups.some((g) => g.tags.includes(t)));
    ungrouped.forEach((tag) => {
      const tagButton = document.createElement('button');
      tagButton.type = 'button';
      tagButton.className = 'tag-filter-chip';
      const state = getTagFilterState(selectedTags, tag);
      tagButton.classList.toggle('include', state === 'include');
      tagButton.classList.toggle('exclude', state === 'exclude');
      tagButton.textContent = state === 'exclude' ? `- ${tag}` : state === 'include' ? `+ ${tag}` : tag;
      tagButton.title = state === 'include' ? 'Included in search' : state === 'exclude' ? 'Excluded from results' : 'Not filtering by tag';
      tagButton.addEventListener('click', () => {
        const currentState = getTagFilterState(selectedTags, tag);
        const nextState = currentState === 'include' ? 'exclude' : currentState === 'exclude' ? 'normal' : 'include';
        if (nextState === 'normal') selectedTags.delete?.(tag); else selectedTags.set(tag, nextState);
        button.textContent = getTagFilterButtonLabel(selectedTags);
        onChange();
        render();
      });
      panel.appendChild(tagButton);
    });
  };

  button.textContent = getTagFilterButtonLabel(selectedTags);
  button.addEventListener("click", () => {
    panel.classList.toggle("hidden");
    render();
  });
  render();
}

let decks = loadDecks();
let imageViewer = document.getElementById("image-viewer");
let viewerImage = document.getElementById("viewer-image");
let viewerAlternateImageSrc = "";
let editButton = document.getElementById("edit-button");
let addCategoryButton = document.getElementById("add-category-button");
let editStatus = document.getElementById("edit-status");
let editDots = document.getElementById("edit-dots");
let appShell = document.querySelector(".app-shell");
let editMode = false;
let dotAnimationTimer = null;
let draggedItem = null;
let draggedDeck = null;
let closetSearchQuery = "";
let favoritesSearchQuery = "";
let closetSearchType = "contains";
let favoritesSearchType = "contains";
let closetTags = loadTags();
let closetTagGroups = loadTagGroups();
let outfitBoardItems = loadOutfitBoard();
let favoriteOutfits = loadFavoriteOutfits();
let closetViewMode = loadClosetViewMode();
let closetTagFilters = new Map();
let favoritesTagFilters = new Map();
window.lastSpawnedOutfitRef = null;
const deleteConfirmation = document.getElementById("delete-confirmation");
const confirmDeleteButton = document.getElementById("confirm-delete-button");
const cancelDeleteButton = document.getElementById("cancel-delete-button");
let pendingDeckDelete = null;

function setEditMode(isActive) {
  editMode = isActive;
  const editBtn = document.getElementById("edit-button");
  const addCatBtn = document.getElementById("add-category-button");
  const status = document.getElementById("edit-status");
  const dots = document.getElementById("edit-dots");
  const shell = document.querySelector(".app-shell");
  const menuBtn = document.getElementById("menu-button");
  const viewToggleBtn = document.getElementById("view-toggle-button");

  if (editBtn) {
    editBtn.textContent = isActive ? "Finish" : "Edit";
    editBtn.classList.toggle("active", isActive);
  }

  if (status) {
    status.classList.toggle("active", isActive);
  }

  document.querySelectorAll(".deck").forEach((deck) => {
    deck.classList.toggle("edit-mode", isActive);
  });

  if (menuBtn) {
    menuBtn.classList.toggle("hidden", isActive);
  }

  if (addCatBtn) {
    addCatBtn.classList.toggle("hidden", !isActive);
  }

  if (viewToggleBtn) {
    viewToggleBtn.classList.toggle("hidden", isActive);
  }

  if (shell) {
    shell.classList.toggle("editing", isActive);
  }

  if (!isActive) {
    closeDeleteConfirmation();
  }

  const tagManagerModal = document.getElementById("tag-manager-modal");
  if (tagManagerModal) {
    openTagManager();
  }

  renderDecks();

  if (dotAnimationTimer) {
    clearInterval(dotAnimationTimer);
    dotAnimationTimer = null;
  }

  if (isActive) {
    const sequence = [".", "..", "...", " "];
    let dotIndex = 0;
    const dots = document.getElementById("edit-dots");
    if (dots) {
      dots.textContent = sequence[0];
    }

    dotAnimationTimer = setInterval(() => {
      dotIndex = (dotIndex + 1) % sequence.length;
      const dotsInInterval = document.getElementById("edit-dots");
      if (dotsInInterval) {
        dotsInInterval.textContent = sequence[dotIndex];
      }
    }, 500);
  } else {
    const dots = document.getElementById("edit-dots");
    if (dots) {
      dots.textContent = ".";
    }
  }
}

function saveEditedNames() {
  document.querySelectorAll(".name-edit-input").forEach((input) => {
    const deckName = input.dataset.deck;
    const index = Number(input.dataset.index);

    if (!decks[deckName] || !Number.isInteger(index)) {
      return;
    }

    const nextValue = input.value.trim();
    const item = decks[deckName][index];

    if (typeof item === "string") {
      if (isImageUrl(item) || isDataUrl(item)) {
        decks[deckName][index] = { src: item, name: nextValue };
      } else {
        decks[deckName][index] = nextValue;
      }
    } else if (isTextObject(item)) {
      decks[deckName][index] = { ...item, text: nextValue };
    } else if (isImageEntry(item)) {
      decks[deckName][index] = { ...item, name: nextValue };
    } else if (typeof item === "object" && item !== null) {
      decks[deckName][index] = { ...item, text: nextValue };
    }
  });

  document.querySelectorAll(".deck-name-input").forEach((input) => {
    const currentName = input.dataset.deck;
    const requestedName = input.value.trim();
    if (!renameCategoryInMemory(currentName, requestedName) && requestedName) {
      input.value = formatCategoryName(currentName);
    }
  });

  saveDecks();
}

function handleDragStart(event) {
  const row = event.currentTarget;
  if (!editMode || !row.dataset.deck || row.dataset.index === undefined) {
    return;
  }

  draggedItem = { deck: row.dataset.deck, index: Number(row.dataset.index) };
  row.classList.add("dragging");

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", `${draggedItem.deck}:${draggedItem.index}`);
  }
}

function handleDragOver(event) {
  const row = event.currentTarget;
  if (!editMode || !draggedItem || row.dataset.deck !== draggedItem.deck) {
    return;
  }

  event.preventDefault();
  row.classList.add("drag-over");
}

function handleDragLeave(event) {
  event.currentTarget.classList.remove("drag-over");
}

function handleDrop(event) {
  const row = event.currentTarget;
  if (!editMode || !draggedItem || row.dataset.deck !== draggedItem.deck) {
    return;
  }

  event.preventDefault();
  const sourceIndex = draggedItem.index;
  const targetIndex = Number(row.dataset.index);

  if (Number.isInteger(targetIndex) && sourceIndex !== targetIndex) {
    const items = decks[draggedItem.deck];
    const [movedItem] = items.splice(sourceIndex, 1);
    const adjustedTargetIndex = targetIndex > sourceIndex ? targetIndex - 1 : targetIndex;
    items.splice(adjustedTargetIndex, 0, movedItem);
    saveDecks();
    renderDecks();
  }

  draggedItem = null;
  document.querySelectorAll("li").forEach((item) => {
    item.classList.remove("dragging", "drag-over");
  });
}

function handleDragEnd(event) {
  event.currentTarget.classList.remove("dragging", "drag-over");
  draggedItem = null;
  document.querySelectorAll("li").forEach((item) => {
    item.classList.remove("dragging", "drag-over");
  });
}

function handleDeckDragStart(event) {
  const section = event.currentTarget;
  if (!editMode || !section.dataset.deck || !collapsedDecks[section.dataset.deck]) {
    return;
  }

  draggedDeck = section.dataset.deck;
  section.classList.add("dragging");

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", `deck:${draggedDeck}`);
  }
}

function handleDeckDragOver(event) {
  const section = event.currentTarget;
  if (!editMode || !draggedDeck || section.dataset.deck === draggedDeck) {
    return;
  }

  event.preventDefault();
  section.classList.add("drag-over");
}

function handleDeckDragLeave(event) {
  event.currentTarget.classList.remove("drag-over");
}

function handleDeckDrop(event) {
  const section = event.currentTarget;
  if (!editMode || !draggedDeck || section.dataset.deck === draggedDeck) {
    return;
  }

  event.preventDefault();
  const sourceDeck = draggedDeck;
  const targetDeck = section.dataset.deck;
  const sourceIndex = deckNames.indexOf(sourceDeck);
  const targetIndex = deckNames.indexOf(targetDeck);

  if (sourceIndex !== -1 && targetIndex !== -1 && sourceIndex !== targetIndex) {
    deckNames.splice(sourceIndex, 1);
    deckNames.splice(targetIndex, 0, sourceDeck);
    saveDecks();
    renderDecks();
  }

  draggedDeck = null;
  document.querySelectorAll(".deck").forEach((item) => {
    item.classList.remove("dragging", "drag-over");
  });
}

function handleDeckDragEnd(event) {
  event.currentTarget.classList.remove("dragging", "drag-over");
  draggedDeck = null;
  document.querySelectorAll(".deck").forEach((item) => {
    item.classList.remove("dragging", "drag-over");
  });
}

function loadDecks() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return cloneDefaultDecks();
  }

  try {
    const parsed = JSON.parse(raw);
    const loadedDecks = Object.keys(parsed).reduce((acc, key) => {
      if (key === "deckOrder" || key === "collapsedDecks") {
        return acc;
      }

      if (Array.isArray(parsed[key])) {
        acc[key] = parsed[key];
      }
      return acc;
    }, {});

    if (parsed && Array.isArray(parsed.deckOrder)) {
      const validOrder = parsed.deckOrder.filter((name) => typeof name === "string" && name in loadedDecks);
      if (validOrder.length) {
        deckNames = validOrder;
      }
    } else if (Object.keys(loadedDecks).length) {
      deckNames = Object.keys(loadedDecks);
    }

    if (parsed && typeof parsed.collapsedDecks === "object" && parsed.collapsedDecks !== null) {
      collapsedDecks = Object.keys(parsed.collapsedDecks).reduce((acc, key) => {
        if (typeof key === "string") {
          acc[key] = Boolean(parsed.collapsedDecks[key]);
        }
        return acc;
      }, {});
    }

    return Object.keys(loadedDecks).length ? loadedDecks : cloneDefaultDecks();
  } catch {
    return cloneDefaultDecks();
  }
}

function saveDecks() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      ...decks,
      deckOrder: deckNames,
      collapsedDecks
    }));
    scheduleGoogleCloudSync();
    return true;
  } catch (error) {
    console.error("Could not save closet data:", error);
    return false;
  }
}

function openDeleteConfirmation(deckName) {
  pendingDeckDelete = deckName;
  const deleteConfirmationElement = document.getElementById("delete-confirmation");
  if (deleteConfirmationElement) {
    deleteConfirmationElement.classList.remove("hidden");
  }
}

function closeDeleteConfirmation() {
  pendingDeckDelete = null;
  const deleteConfirmationElement = document.getElementById("delete-confirmation");
  if (deleteConfirmationElement) {
    deleteConfirmationElement.classList.add("hidden");
  }
}

function confirmDeleteDeck() {
  if (!pendingDeckDelete) {
    return;
  }

  const deckName = pendingDeckDelete;
  pendingDeckDelete = null;

  if (deckName in decks) {
    delete decks[deckName];
  }

  delete collapsedDecks[deckName];
  deckNames = deckNames.filter((name) => name !== deckName);
  saveDecks();
  closeDeleteConfirmation();
  renderDecks();
}

function getGalleryImageKey(image) {
  if (!image) {
    return "";
  }
  if (typeof image === "string") {
    return `src:${image}`;
  }
  if (typeof image.imageId === "string") {
    return `imageId:${image.imageId}`;
  }
  if (typeof image.src === "string") {
    return `src:${image.src}`;
  }
  return "";
}

function normalizeGalleryImage(image) {
  if (typeof image === "string") {
    return {
      src: image,
      addedAt: Date.now(),
      lastEditedAt: Date.now(),
      usageCount: 0
    };
  }

  if (!image || typeof image !== "object") {
    return null;
  }

  const normalized = {
    ...image,
    addedAt: Number.isFinite(Number(image.addedAt)) ? Number(image.addedAt) : Date.now(),
    lastEditedAt: Number.isFinite(Number(image.lastEditedAt)) ? Number(image.lastEditedAt) : Date.now(),
    usageCount: Number.isFinite(Number(image.usageCount)) ? Number(image.usageCount) : 0
  };

  if (typeof normalized.src === "string" || typeof normalized.imageId === "string") {
    return normalized;
  }

  return null;
}

function loadGallery() {
  const raw = localStorage.getItem(IMAGE_GALLERY_KEY);
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(normalizeGalleryImage).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function saveGallery(images) {
  const existing = loadGallery();
  const normalizedImages = [...existing, ...images.map(normalizeGalleryImage)].filter(Boolean);
  const uniqueImages = [];
  const seenKeys = new Set();

  normalizedImages.forEach((image) => {
    const key = getGalleryImageKey(image);
    if (!key || seenKeys.has(key)) {
      return;
    }

    seenKeys.add(key);
    uniqueImages.push(image);
  });

  try {
    localStorage.setItem(IMAGE_GALLERY_KEY, JSON.stringify(uniqueImages));
    scheduleGoogleCloudSync();
    return true;
  } catch (error) {
    console.error("Could not save gallery images:", error);
    return false;
  }
}

function replaceGallery(images) {
  const normalizedImages = images.map(normalizeGalleryImage).filter(Boolean);
  try {
    localStorage.setItem(IMAGE_GALLERY_KEY, JSON.stringify(normalizedImages));
    scheduleGoogleCloudSync();
    return true;
  } catch (error) {
    console.error("Could not update gallery images:", error);
    return false;
  }
}

function loadGallerySortPreference() {
  try {
    const parsed = JSON.parse(localStorage.getItem(GALLERY_SORT_KEY) || "{}");
    return {
      mode: ["addedAt", "lastEditedAt", "usageCount"].includes(parsed.mode) ? parsed.mode : "addedAt",
      direction: parsed.direction === "asc" ? "asc" : "desc"
    };
  } catch {
    return { mode: "addedAt", direction: "desc" };
  }
}

function saveGallerySortPreference(mode, direction) {
  const nextMode = ["addedAt", "lastEditedAt", "usageCount"].includes(mode) ? mode : "addedAt";
  const nextDirection = direction === "asc" ? "asc" : "desc";
  localStorage.setItem(GALLERY_SORT_KEY, JSON.stringify({ mode: nextMode, direction: nextDirection }));
}

function getGallerySortValue(image, mode) {
  const normalized = normalizeGalleryImage(image) || {};
  const value = mode === "usageCount" ? Number(normalized.usageCount || 0) : Number(normalized[mode] || 0);
  return Number.isFinite(value) ? value : 0;
}

function sortGalleryImages(images, mode = "addedAt", direction = "desc") {
  const normalized = images.map(normalizeGalleryImage).filter(Boolean);
  const nextDirection = direction === "asc" ? "asc" : "desc";
  return [...normalized].sort((first, second) => {
    const firstValue = getGallerySortValue(first, mode);
    const secondValue = getGallerySortValue(second, mode);
    const comparison = firstValue < secondValue ? -1 : firstValue > secondValue ? 1 : 0;
    return nextDirection === "asc" ? comparison : comparison * -1;
  });
}

function touchGalleryImage(image, usageDelta = 1) {
  const entryKey = getGalleryImageKey(image);
  if (!entryKey) {
    return;
  }

  const gallery = loadGallery();
  const index = gallery.findIndex((candidate) => getGalleryImageKey(candidate) === entryKey);
  if (index === -1) {
    return;
  }

  const entry = normalizeGalleryImage(gallery[index]) || {};
  entry.lastEditedAt = Date.now();
  entry.usageCount = Math.max(0, Number(entry.usageCount || 0) + Number(usageDelta || 0));
  gallery[index] = entry;
  replaceGallery(gallery);
}

async function deleteGalleryImage(galleryIndex) {
  const gallery = loadGallery();
  const galleryImage = gallery[galleryIndex];
  if (!galleryImage) return;
  const normalizedImage = typeof galleryImage === "string" ? { src: galleryImage } : galleryImage;
  const links = getGalleryImageLinks(normalizedImage);
  const removeImage = async () => {
    links.forEach(({ deckName, index, slot }) => {
      const item = decks[deckName][index];
      if (!isImageEntry(item)) return;
      if (slot === "secondary") {
        const { secondImage, ...updatedItem } = item;
        decks[deckName][index] = updatedItem;
      } else if (item.secondImage) {
        const { secondImage, ...details } = item;
        decks[deckName][index] = { ...details, ...secondImage };
      } else {
        decks[deckName][index] = { text: item.name || "", favorite: item.favorite, description: item.description, tags: item.tags };
      }
    });
    gallery.splice(galleryIndex, 1);
    replaceGallery(gallery);
    saveDecks();
    if (normalizedImage.imageId) {
      await deleteStoredImage(normalizedImage.imageId);
      try {
        await deleteCloudImage(normalizedImage.imageId);
      } catch (error) {
        console.error("Could not delete synced image:", error);
      }
    }
    showImagesPage();
  };
  if (!links.length) {
    await removeImage();
    return;
  }
  const modal = document.createElement("div");
  modal.className = "modal";
  modal.innerHTML = `<div class="modal-content"><h2>Delete image?</h2><p>This image is used by:</p><ul class="gallery-delete-links"></ul><p>Deleting it will remove the image from these items.</p><div class="modal-actions"><button type="button" class="gallery-delete-cancel">Cancel</button><button type="button" class="gallery-delete-confirm danger">Delete image</button></div></div>`;
  document.body.appendChild(modal);
  const linkList = modal.querySelector(".gallery-delete-links");
  links.forEach((link) => {
    const row = document.createElement("li");
    row.textContent = `${formatCategoryName(link.deckName)} — ${link.name}${link.slot === "secondary" ? " (second image)" : ""}`;
    linkList.appendChild(row);
  });
  modal.querySelector(".gallery-delete-cancel").addEventListener("click", () => modal.remove());
  modal.querySelector(".gallery-delete-confirm").addEventListener("click", async () => { modal.remove(); await removeImage(); });
  modal.addEventListener("click", (event) => { if (event.target === modal) modal.remove(); });
}

async function moveExistingPhotosToImageStorage() {
  let galleryChanged = false;
  let decksChanged = false;
  const gallery = loadGallery();

  const updatedGallery = await Promise.all(gallery.map(async (image) => {
    if (typeof image === "string" && isDataUrl(image)) {
      galleryChanged = true;
      return { imageId: await storeImageData(image) };
    }
    return image;
  }));

  for (const deckName of Object.keys(decks)) {
    decks[deckName] = await Promise.all(decks[deckName].map(async (item) => {
      if (typeof item === "string" && isDataUrl(item)) {
        decksChanged = true;
        return { imageId: await storeImageData(item), name: "", favorite: false };
      }
      if (isImageEntry(item) && typeof item.src === "string" && isDataUrl(item.src)) {
        decksChanged = true;
        const { src, ...details } = item;
        return { ...details, imageId: await storeImageData(src) };
      }
      return item;
    }));
  }

  if (galleryChanged) {
    replaceGallery(updatedGallery);
  }
  if (decksChanged) {
    saveDecks();
  }
}

function loadFavoriteHeartColor() {
  if (isFavoriteHeartColorLocked()) {
    return getThemeFavoriteHeartColor();
  }
  const color = localStorage.getItem(FAVORITE_HEART_COLOR_KEY);
  return color || "#d43d4a";
}

function saveFavoriteHeartColor(color) {
  if (isFavoriteHeartColorLocked()) {
    color = getThemeFavoriteHeartColor();
  }
  localStorage.setItem(FAVORITE_HEART_COLOR_KEY, color);
  scheduleGoogleCloudSync();
}

function isFavoriteHeartColorLocked() {
  return localStorage.getItem(FAVORITE_HEART_COLOR_LOCKED_KEY) === "true";
}

function saveFavoriteHeartColorLocked(locked) {
  if (locked) {
    localStorage.setItem(FAVORITE_HEART_COLOR_LOCKED_KEY, "true");
  } else {
    localStorage.removeItem(FAVORITE_HEART_COLOR_LOCKED_KEY);
  }
  scheduleGoogleCloudSync();
}

function getThemeFavoriteHeartColor() {
  return getComputedStyle(document.documentElement).getPropertyValue("--theme-favorite-color").trim();
}

function loadTags() {
  try {
    const tags = JSON.parse(localStorage.getItem(TAGS_KEY));
    return Array.isArray(tags) ? tags.filter((tag) => typeof tag === "string" && tag.trim()) : [];
  } catch {
    return [];
  }
}

function loadTagGroups() {
  try {
    const raw = localStorage.getItem(TAG_GROUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((g) => ({
      id: typeof g.id === 'string' ? g.id : crypto.randomUUID(),
      name: typeof g.name === 'string' ? g.name : 'Group',
      tags: Array.isArray(g.tags) ? g.tags.filter((t) => typeof t === 'string') : [],
      collapsed: Boolean(g.collapsed)
    }));
  } catch {
    return [];
  }
}

function saveTagGroups() {
  try {
    localStorage.setItem(TAG_GROUPS_KEY, JSON.stringify(closetTagGroups));
    scheduleGoogleCloudSync();
    return true;
  } catch (e) {
    console.error('Could not save tag groups:', e);
    return false;
  }
}

function findGroupById(id) {
  return closetTagGroups.find((g) => g.id === id) || null;
}

function assignTagToGroup(tag, groupId) {
  // remove from any existing group
  closetTagGroups.forEach((g) => {
    g.tags = g.tags.filter((t) => t !== tag);
  });
  if (!groupId) {
    saveTagGroups();
    return;
  }
  const g = findGroupById(groupId);
  if (!g) return;
  if (!g.tags.includes(tag)) g.tags.push(tag);
  saveTagGroups();
}

function createTagGroup(name) {
  const id = crypto.randomUUID();
  closetTagGroups.push({ id, name: name || 'Group', tags: [], collapsed: false });
  saveTagGroups();
  return id;
}

function deleteTagGroup(id) {
  if (!editMode) return;
  closetTagGroups = closetTagGroups.filter((g) => g.id !== id);
  saveTagGroups();
}

function deleteTagCompletely(tag) {
  if (!editMode) return;

  const stripTag = (item) => {
    if (!item || typeof item !== "object") return item;
    return { ...item, tags: (item.tags || []).filter((itemTag) => itemTag !== tag) };
  };

  closetTags = closetTags.filter((existingTag) => existingTag !== tag);
  Object.keys(decks).forEach((deckName) => {
    decks[deckName] = decks[deckName].map(stripTag);
  });
  closetTagGroups.forEach((group) => {
    group.tags = group.tags.filter((groupTag) => groupTag !== tag);
  });
  outfitBoardItems = outfitBoardItems.map(stripTag);
  favoriteOutfits = favoriteOutfits.map((outfit) => {
    if (!outfit || typeof outfit !== "object") return outfit;
    return {
      ...stripTag(outfit),
      items: Array.isArray(outfit.items) ? outfit.items.map(stripTag) : []
    };
  });

  saveTags();
  saveDecks();
  saveTagGroups();
  saveOutfitBoard();
  saveFavoriteOutfits();
}

function toggleGroupCollapsed(id) {
  const g = findGroupById(id);
  if (!g) return;
  g.collapsed = !g.collapsed;
  saveTagGroups();
}

function saveTags() {
  localStorage.setItem(TAGS_KEY, JSON.stringify(closetTags));
  scheduleGoogleCloudSync();
}

function loadOutfitBoard() {
  try {
    const items = JSON.parse(localStorage.getItem(OUTFIT_BOARD_KEY));
    return Array.isArray(items) ? items.filter((item) => item && (item.src || item.imageId)) : [];
  } catch {
    return [];
  }
}

function saveOutfitBoard() {
  localStorage.setItem(OUTFIT_BOARD_KEY, JSON.stringify(outfitBoardItems));
  scheduleGoogleCloudSync();
}

function loadFavoriteOutfits() {
  try {
    const outfits = JSON.parse(localStorage.getItem(FAVORITE_OUTFITS_KEY));
    return Array.isArray(outfits)
      ? outfits
          .filter((outfit) => Array.isArray(outfit?.items))
          .map((outfit) => ({
            ...outfit,
            favorite: Boolean(outfit.favorite),
            items: Array.isArray(outfit.items) ? outfit.items : []
          }))
      : [];
  } catch {
    return [];
  }
}

function saveFavoriteOutfits() {
  localStorage.setItem(FAVORITE_OUTFITS_KEY, JSON.stringify(favoriteOutfits.map((outfit) => ({
    ...outfit,
    favorite: Boolean(outfit.favorite),
    items: Array.isArray(outfit.items) ? outfit.items : []
  }))));
  scheduleGoogleCloudSync();
}

function getOrderedSavedOutfits() {
  return [...favoriteOutfits].sort((left, right) => Number(Boolean(right.favorite)) - Number(Boolean(left.favorite)) || 0);
}

function isLastSpawnedOutfitStillValid() {
  if (!window.lastSpawnedOutfitRef || !outfitBoardItems.length) {
    return false;
  }
  return favoriteOutfits.some((outfit) => outfit && outfit.id === window.lastSpawnedOutfitRef.id);
}

function toggleOutfitFavorite(outfitIndex, triggerButton = null) {
  const outfit = favoriteOutfits[outfitIndex];
  if (!outfit) {
    return;
  }

  outfit.favorite = !Boolean(outfit.favorite);
  saveFavoriteOutfits();

  if (currentPage === "favorites") {
    showFavoritesPage();
    return;
  }

  if (triggerButton) {
    const isFavorite = Boolean(outfit.favorite);
    triggerButton.classList.toggle("filled", isFavorite);
    triggerButton.innerHTML = isIos() ? heartSvg() : (isFavorite ? "❤" : "♡");
    triggerButton.setAttribute("aria-label", isFavorite ? "Unfavorite outfit" : "Favorite outfit");
  }
}

function loadClosetViewMode() {
  const viewMode = localStorage.getItem(CLOSET_VIEW_KEY);
  return ["list", "gallery", "condensed"].includes(viewMode) ? viewMode : "list";
}

function saveClosetViewMode() {
  localStorage.setItem(CLOSET_VIEW_KEY, closetViewMode);
}

function getNextViewMode() {
  return closetViewMode === "list" ? "gallery" : closetViewMode === "gallery" ? "condensed" : "list";
}

function getViewToggleLabel() {
  return closetViewMode === "list" ? "☰" : closetViewMode === "gallery" ? "⠿" : "▦";
}

function getViewModeName() {
  return closetViewMode === "list" ? "List view" : closetViewMode === "gallery" ? "Gallery view" : "Condensed gallery view";
}

function applyFavoriteHeartColor(color = loadFavoriteHeartColor()) {
  const favoriteColor = isFavoriteHeartColorLocked() ? getThemeFavoriteHeartColor() : color;
  document.documentElement.style.setProperty("--favorite-heart-color", favoriteColor);
}

function loadColorTheme() {
  const savedTheme = localStorage.getItem(COLOR_THEME_KEY);
  if (
    savedTheme === "light" ||
    savedTheme === "dark" ||
    savedTheme === "gray" ||
    savedTheme === "bright-red" ||
    savedTheme === "dark-red" ||
    savedTheme === "dark-orange" ||
    savedTheme === "dark-yellow" ||
    savedTheme === "dark-green" ||
    savedTheme === "dark-blue" ||
    savedTheme === "dark-purple" ||
    savedTheme === "bright-orange" ||
    savedTheme === "bright-yellow" ||
    savedTheme === "bright-green" ||
    savedTheme === "bright-blue" ||
    savedTheme === "bright-purple" ||
    savedTheme === "pastel-red" ||
    savedTheme === "pastel-orange" ||
    savedTheme === "pastel-yellow" ||
    savedTheme === "pastel-green" ||
    savedTheme === "pastel-blue" ||
    savedTheme === "pastel-purple"
  ) {
    return savedTheme;
  }
  return DEFAULT_COLOR_THEME;
}

function applyColorTheme(theme = loadColorTheme()) {
  document.documentElement.dataset.colorTheme = theme;
  if (isFavoriteHeartColorLocked()) {
    applyFavoriteHeartColor();
  }
}

function clearFavoritesSearch() {
  favoritesSearchQuery = "";
  favoritesSearchType = "contains";
}

function clearClosetSearch() {
  closetSearchQuery = "";
  closetSearchType = "contains";
}

function ensureGalleryImage(src) {
  if (!src) {
    return;
  }

  const existing = loadGallery();
  if (!existing.includes(src)) {
    saveGallery([...existing, src]);
  }
}

function savePendingSelection(selection) {
  localStorage.setItem(PENDING_IMAGE_SELECTION_KEY, JSON.stringify(selection));
}

function loadPendingSelection() {
  const raw = localStorage.getItem(PENDING_IMAGE_SELECTION_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw);
    return parsed && parsed.src && parsed.deck ? parsed : null;
  } catch {
    return null;
  }
}

function clearPendingSelection() {
  localStorage.removeItem(PENDING_IMAGE_SELECTION_KEY);
}

function savePendingImageTarget(target) {
  localStorage.setItem(PENDING_IMAGE_TARGET_KEY, JSON.stringify(target));
}

function loadPendingImageTarget() {
  const raw = localStorage.getItem(PENDING_IMAGE_TARGET_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw);
    return parsed && parsed.deck && Number.isInteger(parsed.index) ? parsed : null;
  } catch {
    return null;
  }
}

function clearPendingImageTarget() {
  localStorage.removeItem(PENDING_IMAGE_TARGET_KEY);
}

function applyPendingSelection() {
  const selection = loadPendingSelection();
  if (!selection) {
    return;
  }

  const form = document.querySelector(`.item-form[data-deck="${selection.deck}"]`);
  if (!form) {
    return;
  }

  const input = form.querySelector("input[type='text']");
  if (input) {
    input.value = selection.src;
    input.focus();
  }

  clearPendingSelection();
}

function createDeckSection(deckName) {
  const section = document.createElement("section");
  section.className = "deck";
  section.dataset.deck = deckName;
  section.innerHTML = `
    <div class="deck-header">
      <h2></h2>
      <div class="header-actions">
        <button type="button" class="collapse-toggle" data-deck="${deckName}">Collapse</button>
        <button type="button" class="delete-deck-button" data-deck="${deckName}">🗑</button>
      </div>
    </div>
    <div class="collapsed-note"></div>
    <ul></ul>
    <form class="item-form" data-deck="${deckName}">
      <input type="text" placeholder="Type text" />
      <button type="submit">Add</button>
    </form>
  `;
  return section;
}

function ensureDeckSection(deckName) {
  let section = document.querySelector(`.deck[data-deck="${deckName}"]`);
  if (!section) {
    section = createDeckSection(deckName);
  }

  if (!section.dataset.listenersAdded) {
    section.addEventListener("dragstart", handleDeckDragStart);
    section.addEventListener("dragover", handleDeckDragOver);
    section.addEventListener("dragleave", handleDeckDragLeave);
    section.addEventListener("drop", handleDeckDrop);
    section.addEventListener("dragend", handleDeckDragEnd);
    section.dataset.listenersAdded = "true";
  }

  return section;
}

function renderDecks() {
  const deckGrid = document.querySelector(".deck-grid");
  const searchInput = document.getElementById("closet-search");
  const searchTypeInput = document.getElementById("closet-search-type");
  const searchEmptyMessage = document.getElementById("closet-search-empty");
  const searchQuery = closetSearchQuery.trim();
  let visibleItemCount = 0;
  deckGrid.innerHTML = "";
  deckGrid.classList.toggle("gallery-view", closetViewMode === "gallery" && !editMode);
  deckGrid.classList.toggle("condensed-view", closetViewMode === "condensed" && !editMode);
  deckGrid.classList.toggle("list-view", closetViewMode === "list" || editMode);

  if (searchInput) {
    searchInput.value = closetSearchQuery;
  }
  if (searchTypeInput) {
    searchTypeInput.value = closetSearchType;
  }

  deckNames.forEach((deckName) => {
    const matchingItems = decks[deckName]
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => (!searchQuery || itemMatchesSearch(item, searchQuery, closetSearchType)) && itemMatchesTags(item, closetTagFilters));

    if ((searchQuery || closetTagFilters.size) && matchingItems.length === 0) {
      return;
    }

    visibleItemCount += matchingItems.length;
    const section = ensureDeckSection(deckName);
    if (!section) {
      return;
    }

    section.classList.toggle("edit-mode", editMode);
    deckGrid.appendChild(section);

    const list = section.querySelector("ul");
    const toggle = section.querySelector(".collapse-toggle");
    const collapsedNote = section.querySelector(".collapsed-note");

    section.classList.toggle("collapsed", collapsedDecks[deckName]);
    section.draggable = editMode && collapsedDecks[deckName];

    if (toggle) {
      toggle.textContent = collapsedDecks[deckName] ? "\u25B2" : "\u25BC";
      toggle.setAttribute("aria-label", collapsedDecks[deckName] ? "Expand category" : "Collapse category");
    }

    const header = section.querySelector("h2");
    if (header) {
      const title = formatCategoryName(deckName);
      if (editMode) {
        const nameInput = document.createElement("input");
        nameInput.className = "deck-name-input";
        nameInput.type = "text";
        nameInput.value = title;
        nameInput.dataset.deck = deckName;
        nameInput.setAttribute("aria-label", `Category name: ${title}`);
        nameInput.addEventListener("blur", () => {
          const currentName = nameInput.dataset.deck;
          const requestedName = nameInput.value.trim();
          if (!requestedName) {
            nameInput.value = formatCategoryName(currentName);
            return;
          }

          if (renameCategoryInMemory(currentName, requestedName)) {
            const nextName = requestedName.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
            nameInput.dataset.deck = nextName;
            const section = nameInput.closest(".deck");
            if (section) {
              section.dataset.deck = nextName;
              section.querySelectorAll("[data-deck]").forEach((element) => {
                element.dataset.deck = nextName;
              });
            }
          } else {
            nameInput.value = formatCategoryName(currentName);
          }
        });
        header.replaceChildren(nameInput);
      } else {
        header.textContent = `${title} (${matchingItems.length})`;
      }
    }

    if (collapsedNote) {
      collapsedNote.textContent = collapsedDecks[deckName] && editMode
        ? "Drag to reorder"
        : "";
    }

    list.innerHTML = "";

    matchingItems.forEach(({ item, index }) => {
      const row = document.createElement("li");
      row.dataset.deck = deckName;
      row.dataset.index = index;
      row.draggable = editMode;
      row.addEventListener("dragstart", handleDragStart);
      row.addEventListener("dragover", handleDragOver);
      row.addEventListener("dragleave", handleDragLeave);
      row.addEventListener("drop", handleDrop);
      row.addEventListener("dragend", handleDragEnd);

      const content = document.createElement("div");
      content.className = "content";

      const isFavorite = isItemFavorite(item);
      row.classList.toggle("favorite", isFavorite);

      if (isImageEntry(item)) {
        const imageGroup = document.createElement("div");
        imageGroup.className = "image-entry";

        const image = document.createElement("img");
        image.alt = "clothing item";
        hydrateStoredImage(image, item);
        if (editMode) {
          image.classList.add("editable-item-image");
          image.title = "Choose a replacement image";
          image.addEventListener("click", () => {
            savePendingImageTarget({ deck: deckName, index, slot: "primary" });
            showImagesPage();
          });
        } else {
          addImageInteractions(image, item, item.secondImage);
        }
        imageGroup.appendChild(image);

        if (editMode && item.secondImage) {
          const secondImage = document.createElement("img");
          secondImage.className = "secondary-item-image editable-item-image";
          secondImage.alt = "second clothing item photo";
          hydrateStoredImage(secondImage, item.secondImage);
          secondImage.title = "Choose a replacement image";
          secondImage.addEventListener("click", () => {
            savePendingImageTarget({ deck: deckName, index, slot: "secondary" });
            showImagesPage();
          });
          imageGroup.appendChild(secondImage);
        }

        if (editMode) {
          const nameInput = document.createElement("input");
          nameInput.className = "name-edit-input";
          nameInput.type = "text";
          nameInput.value = item.name || "";
          nameInput.dataset.deck = deckName;
          nameInput.dataset.index = index;
          nameInput.placeholder = "Name";
          imageGroup.appendChild(nameInput);
        } else if (item.name) {
          const label = document.createElement("span");
          label.className = "item-name-link";
          label.textContent = item.name;
          label.addEventListener("click", () => openItemDetails(deckName, index));
          imageGroup.appendChild(label);
        }

        content.appendChild(imageGroup);
      } else if (isImageUrl(item) || isDataUrl(item)) {
        const image = document.createElement("img");
        image.src = item;
        image.alt = "clothing item";
        if (editMode) {
          image.classList.add("editable-item-image");
          image.title = "Choose a replacement image";
          image.addEventListener("click", () => {
            savePendingImageTarget({ deck: deckName, index, slot: "primary" });
            showImagesPage();
          });
        } else {
          addImageInteractions(image, item);
        }
        content.appendChild(image);

        if (editMode) {
          const nameInput = document.createElement("input");
          nameInput.className = "name-edit-input";
          nameInput.type = "text";
          nameInput.value = "";
          nameInput.dataset.deck = deckName;
          nameInput.dataset.index = index;
          nameInput.placeholder = "Name";
          content.appendChild(nameInput);
        }
      } else if (isTextObject(item)) {
        if (editMode) {
          const nameInput = document.createElement("input");
          nameInput.className = "name-edit-input";
          nameInput.type = "text";
          nameInput.value = item.text;
          nameInput.dataset.deck = deckName;
          nameInput.dataset.index = index;
          nameInput.placeholder = "Name";
          content.appendChild(nameInput);
        } else {
          const label = document.createElement("span");
          label.className = "item-name-link";
          label.textContent = item.text;
          label.addEventListener("click", () => openItemDetails(deckName, index));
          content.appendChild(label);
        }
      } else {
        if (editMode) {
          const nameInput = document.createElement("input");
          nameInput.className = "name-edit-input";
          nameInput.type = "text";
          nameInput.value = item;
          nameInput.dataset.deck = deckName;
          nameInput.dataset.index = index;
          nameInput.placeholder = "Name";
          content.appendChild(nameInput);
        } else {
          const label = document.createElement("span");
          label.className = "item-name-link";
          label.textContent = item;
          label.addEventListener("click", () => openItemDetails(deckName, index));
          content.appendChild(label);
        }
      }

      row.appendChild(content);

      if (!editMode) {
        const favoriteButton = document.createElement("button");
        favoriteButton.type = "button";
        favoriteButton.className = `favorite-toggle${isFavorite ? " filled" : ""}`;
        favoriteButton.dataset.deck = deckName;
        favoriteButton.dataset.index = index;
        favoriteButton.setAttribute("aria-label", isFavorite ? "Unfavorite item" : "Favorite item");
        if (isIos()) {
          favoriteButton.innerHTML = isFavorite ? heartSvg() : heartSvg();
        } else {
          favoriteButton.textContent = isFavorite ? "❤" : "♡";
        }
        row.appendChild(favoriteButton);
      }

      if (editMode) {
        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.dataset.deck = deckName;
        removeButton.dataset.index = index;
        removeButton.textContent = "x";
        row.appendChild(removeButton);

        if (isImageEntry(item) && item.secondImage) {
          const swapPhotoButton = document.createElement("button");
          swapPhotoButton.type = "button";
          swapPhotoButton.className = "swap-photo-button";
          swapPhotoButton.textContent = "↔";
          swapPhotoButton.dataset.deck = deckName;
          swapPhotoButton.dataset.index = index;
          swapPhotoButton.setAttribute("aria-label", "Switch main and second photo");
          row.appendChild(swapPhotoButton);
        } else {
          const addPhotoButton = document.createElement("button");
          addPhotoButton.type = "button";
          addPhotoButton.className = "add-photo-button";
          addPhotoButton.textContent = "+";
          addPhotoButton.dataset.deck = deckName;
          addPhotoButton.dataset.index = index;
          addPhotoButton.setAttribute("aria-label", "Add another photo");
          row.appendChild(addPhotoButton);
        }
      }

      list.appendChild(row);
    });

    deckGrid.appendChild(section);
  });

  if (searchEmptyMessage) {
    searchEmptyMessage.classList.toggle("hidden", !searchQuery || visibleItemCount > 0);
  }
}

function bindMainPageEvents() {
  const menuButton = document.getElementById("menu-button");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const sidebarClose = document.getElementById("sidebar-close");
  const menuFavorites = document.getElementById("menu-favorites");
  const menuOutfits = document.getElementById("menu-outfits");
  const menuGallery = document.getElementById("menu-gallery");
  const menuOutfit = document.getElementById("menu-outfit");
  const editBtn = document.getElementById("edit-button");
  const addCategoryBtn = document.getElementById("add-category-button");
  const tagsButton = document.getElementById("tags-button");
  const viewToggleButton = document.getElementById("view-toggle-button");
  const confirmDeleteButton = document.getElementById("confirm-delete-button");
  const cancelDeleteButton = document.getElementById("cancel-delete-button");
  const deleteConfirmationElement = document.getElementById("delete-confirmation");
  const addCategoryModal = document.getElementById("add-category-modal");
  const closetSearch = document.getElementById("closet-search");
  const closetSearchTypeInput = document.getElementById("closet-search-type");
  const categoryNameInput = document.getElementById("category-name-input");
  const saveCategoryButton = document.getElementById("save-category-button");
  const cancelCategoryButton = document.getElementById("cancel-category-button");

  if (menuButton) {
    menuButton.addEventListener("click", openSidebar);
  }

  if (sidebarClose) {
    sidebarClose.addEventListener("click", closeSidebar);
  }

  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener("click", closeSidebar);
  }

  if (menuFavorites) {
    menuFavorites.addEventListener("click", () => {
      clearClosetSearch();
      closeSidebar();
      showFavoritesPage();
    });
  }

  if (menuOutfits) {
    menuOutfits.addEventListener("click", () => {
      clearClosetSearch();
      closeSidebar();
      showOutfitsPage();
    });
  }

  if (menuGallery) {
    menuGallery.addEventListener("click", () => {
      clearClosetSearch();
      closeSidebar();
      showImagesPage();
    });
  }

  if (menuOutfit) {
    menuOutfit.addEventListener("click", () => {
      clearClosetSearch();
      closeSidebar();
      showOutfitMaker();
    });
  }

  if (editBtn) {
    editBtn.addEventListener("click", () => {
      if (editMode) {
        saveEditedNames();
      }
      setEditMode(!editMode);
    });
  }

  if (addCategoryBtn) {
    addCategoryBtn.addEventListener("click", handleAddCategory);
  }

  if (tagsButton) {
    tagsButton.addEventListener("click", openTagManager);
  }

  if (viewToggleButton) {
    viewToggleButton.textContent = getViewToggleLabel();
    viewToggleButton.setAttribute("aria-label", `${getViewModeName()}. Change view`);
    viewToggleButton.addEventListener("click", () => {
      closetViewMode = getNextViewMode();
      saveClosetViewMode();
      renderDecks();
      const refreshedButton = document.getElementById("view-toggle-button");
      if (refreshedButton) {
        refreshedButton.textContent = getViewToggleLabel();
        refreshedButton.setAttribute("aria-label", `${getViewModeName()}. Change view`);
      }
    });
  }

  bindTagFilter("closet-tag-filter-button", "closet-tag-filter-panel", closetTagFilters, renderDecks);

  if (saveCategoryButton) {
    saveCategoryButton.addEventListener("click", saveNewCategory);
  }

  if (cancelCategoryButton) {
    cancelCategoryButton.addEventListener("click", closeAddCategoryModal);
  }

  if (categoryNameInput) {
    categoryNameInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        saveNewCategory();
      } else if (event.key === "Escape") {
        closeAddCategoryModal();
      }
    });
  }

  if (addCategoryModal) {
    addCategoryModal.addEventListener("click", (event) => {
      if (event.target === addCategoryModal) {
        closeAddCategoryModal();
      }
    });
  }

  if (closetSearch) {
    closetSearch.addEventListener("input", () => {
      closetSearchQuery = closetSearch.value;
      renderDecks();
      document.getElementById("closet-search")?.focus();
    });
  }

  if (closetSearchTypeInput) {
    closetSearchTypeInput.addEventListener("change", () => {
      closetSearchType = closetSearchTypeInput.value;
      renderDecks();
    });
  }

  if (confirmDeleteButton) {
    confirmDeleteButton.addEventListener("click", () => {
      confirmDeleteDeck();
    });
  }

  if (cancelDeleteButton) {
    cancelDeleteButton.addEventListener("click", () => {
      closeDeleteConfirmation();
    });
  }

  if (deleteConfirmationElement) {
    deleteConfirmationElement.addEventListener("click", (event) => {
      if (event.target === deleteConfirmationElement) {
        closeDeleteConfirmation();
      }
    });
  }
}

function handleAddCategory() {
  const modal = document.getElementById("add-category-modal");
  const input = document.getElementById("category-name-input");
  if (!modal || !input) {
    return;
  }

  input.value = "";
  modal.classList.remove("hidden");
  input.focus();
}

function closeAddCategoryModal() {
  const modal = document.getElementById("add-category-modal");
  if (modal) {
    modal.classList.add("hidden");
  }
}

function openTagManager() {
  const existingModal = document.getElementById("tag-manager-modal");
  if (existingModal) existingModal.remove();

  const modal = document.createElement("div");
  modal.id = "tag-manager-modal";
  modal.className = "modal";
  modal.innerHTML = `
    <div class="modal-content tag-manager-content">
      <h2>Your tags</h2>
      <div style="display:flex;gap:0.5rem;align-items:center;justify-content:space-between;">
        <div class="tag-manager-controls">
          <button type="button" class="tag-create-button" aria-label="Create a new tag">+ Tag</button>
          <button type="button" class="group-create-button" aria-label="Create a new group">+ Group</button>
        </div>
      </div>
      <div class="tag-manager-list"></div>
      <div class="tag-create-form hidden">
        <input type="text" maxlength="40" placeholder="Tag name" />
        <button type="button" class="tag-save-button">Add tag</button>
      </div>
      <div class="group-create-form hidden">
        <input type="text" maxlength="40" placeholder="Group name" />
        <button type="button" class="group-save-button">Add group</button>
      </div>
      <div class="modal-actions"><button type="button" class="tag-manager-close">Done</button></div>
    </div>
  `;
  document.body.appendChild(modal);

  const list = modal.querySelector(".tag-manager-list");
  const createButton = modal.querySelector(".tag-create-button");
  const createForm = modal.querySelector(".tag-create-form");
  const nameInput = createForm.querySelector("input");
  const createGroupButton = modal.querySelector('.group-create-button');
  const groupCreateForm = modal.querySelector('.group-create-form');
  const groupNameInput = groupCreateForm.querySelector('input');

  const renderTags = () => {
    list.replaceChildren();

    if (!closetTags.length && !closetTagGroups.length) {
      const note = document.createElement('p');
      note.className = 'empty-message';
      note.textContent = 'Create a tag to get started.';
      list.appendChild(note);
      return;
    }

    // render groups
    closetTagGroups.forEach((group) => {
      const groupRow = document.createElement('div');
      groupRow.className = 'tag-group-row';

      const header = document.createElement('div');
      header.className = 'tag-group-header';

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'tag-group-toggle';
      toggle.textContent = group.collapsed ? '▸' : '▾';
      toggle.addEventListener('click', () => { group.collapsed = !group.collapsed; saveTagGroups(); renderTags(); });

      const title = document.createElement('strong');
      title.textContent = group.name;

      const deleteGroup = document.createElement('button');
      if (editMode) {
        deleteGroup.type = 'button';
        deleteGroup.className = 'delete-tag-group-button';
        deleteGroup.textContent = '🗑';
        deleteGroup.title = 'Delete group';
        deleteGroup.addEventListener('click', () => {
          if (!editMode) return;
          if (!confirm(`Delete tag group "${group.name}"?`)) return;
          deleteTagGroup(group.id);
          renderTags();
        });
        header.append(toggle, title, deleteGroup);
      } else {
        header.append(toggle, title);
      }
      groupRow.appendChild(header);

      const groupList = document.createElement('div');
      groupList.className = 'tag-group-list';
      if (!group.collapsed) {
        group.tags.forEach((tag) => {
          const tagRow = document.createElement('div');
          tagRow.className = 'tag-manager-item';
          const pill = document.createElement('span');
          pill.className = 'item-tag';
          pill.textContent = tag;
          const removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.className = 'remove-item-tag-button';
          removeBtn.textContent = '×';
          removeBtn.title = 'Remove from group';
          removeBtn.addEventListener('click', () => { group.tags = group.tags.filter((t) => t !== tag); saveTagGroups(); renderTags(); });
          tagRow.append(pill, removeBtn);
          if (editMode) {
            const deleteTagButton = document.createElement('button');
            deleteTagButton.type = 'button';
            deleteTagButton.className = 'delete-tag-button';
            deleteTagButton.textContent = '×';
            deleteTagButton.title = 'Delete tag';
            deleteTagButton.setAttribute('aria-label', `Delete ${tag} tag`);
            deleteTagButton.addEventListener('click', () => {
              if (!editMode) return;
              if (!confirm(`Delete tag "${tag}" everywhere?`)) return;
              deleteTagCompletely(tag);
              renderTags();
              renderDecks();
            });
            tagRow.append(deleteTagButton);
          }
          groupList.appendChild(tagRow);
        });
      }
      groupRow.appendChild(groupList);
      list.appendChild(groupRow);
    });

    // render ungrouped tags
    const ungroupedTags = closetTags.filter((t) => !closetTagGroups.some((g) => g.tags.includes(t)));
    ungroupedTags.forEach((tag) => {
      const tagRow = document.createElement('div');
      tagRow.className = 'tag-manager-item';
      const pill = document.createElement('span');
      pill.className = 'item-tag';
      pill.textContent = tag;

      const assignSelect = document.createElement('select');
      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = '— Group —';
      assignSelect.appendChild(emptyOpt);
      closetTagGroups.forEach((g) => { const opt = document.createElement('option'); opt.value = g.id; opt.textContent = g.name; assignSelect.appendChild(opt); });
      assignSelect.addEventListener('change', () => { assignTagToGroup(tag, assignSelect.value || null); renderTags(); });

      const deleteButton = document.createElement('button');
      if (editMode) {
        deleteButton.type = 'button';
        deleteButton.className = 'delete-tag-button';
        deleteButton.textContent = '×';
        deleteButton.setAttribute('aria-label', `Delete ${tag} tag`);
        deleteButton.addEventListener('click', () => {
          if (!editMode) return;
          if (!confirm(`Delete tag "${tag}" everywhere?`)) return;
          deleteTagCompletely(tag);
          renderTags();
          renderDecks();
        });
        tagRow.append(pill, assignSelect, deleteButton);
      } else {
        tagRow.append(pill, assignSelect);
      }
      list.appendChild(tagRow);
    });
  };
  renderTags();

  createButton.addEventListener("click", () => { createForm.classList.remove("hidden"); nameInput.focus(); });
  modal.querySelector(".tag-save-button").addEventListener("click", () => {
    const tagName = nameInput.value.trim();
    if (!tagName || closetTags.some((tag) => tag.toLowerCase() === tagName.toLowerCase())) return;
    closetTags.push(tagName);
    saveTags();
    nameInput.value = "";
    createForm.classList.add("hidden");
    renderTags();
  });

  createGroupButton.addEventListener('click', () => { groupCreateForm.classList.remove('hidden'); groupNameInput.focus(); });
  modal.querySelector('.group-save-button').addEventListener('click', () => {
    const gName = groupNameInput.value.trim();
    if (!gName) return;
    createTagGroup(gName);
    groupNameInput.value = '';
    groupCreateForm.classList.add('hidden');
    renderTags();
  });
  const close = () => modal.remove();
  modal.querySelector(".tag-manager-close").addEventListener("click", close);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) close();
  });
}

function saveNewCategory() {
  const input = document.getElementById("category-name-input");
  const name = input ? input.value.trim() : "";
  if (!name) {
    input?.focus();
    return;
  }

  const normalizedKey = name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
  let deckKey = normalizedKey || "new-category";
  let suffix = 1;
  while (decks[deckKey] || deckNames.includes(deckKey)) {
    deckKey = `${normalizedKey || "new-category"}-${suffix}`;
    suffix += 1;
  }

  decks[deckKey] = [];
  collapsedDecks[deckKey] = false;
  deckNames.push(deckKey);
  saveDecks();
  closeAddCategoryModal();
  renderDecks();
}

function showMainPage() {
  currentPage = "closet";
  document.body.innerHTML = `
    <div class="top-buttons">
      <div class="top-buttons-left">
        <button type="button" id="menu-button" class="page-switch menu-button" aria-label="Open menu">☰</button>
        <button type="button" id="edit-button" class="page-switch edit-button">Edit</button>
      </div>
      <div class="top-buttons-right">
        <button type="button" id="tags-button" class="page-switch tags-button">Tags</button>
        <button type="button" id="view-toggle-button" class="page-switch view-toggle-button" aria-label="Switch to gallery view">Gallery</button>
        <button type="button" id="add-category-button" class="page-switch add-category-button hidden" aria-label="Add category">+</button>
      </div>
    </div>
    <div id="sidebar-backdrop" class="sidebar-backdrop hidden"></div>
    <aside id="sidebar" class="sidebar hidden" aria-hidden="true">
      <button type="button" id="sidebar-close" class="sidebar-close" aria-label="Close menu">×</button>
      <nav class="sidebar-nav" aria-label="Page options">
        <button type="button" id="menu-favorites" class="sidebar-item">My Favorites</button>
        <button type="button" id="menu-outfits" class="sidebar-item">Outfits</button>
        <button type="button" id="menu-gallery" class="sidebar-item">The Image Gallery</button>
        <button type="button" id="menu-outfit" class="sidebar-item">Outfit Maker</button>
      </nav>
    </aside>
    <div id="edit-status" class="edit-status" aria-live="polite">
      <span>Editing mode</span>
      <span id="edit-dots" class="edit-dots">.</span>
    </div>
    <main class="app-shell">
      <h1 class="page-title"><span class="title-text">The Closet</span></h1>
      <div class="search-box">
        <label class="sr-only" for="closet-search">Search closet items</label>
        <input id="closet-search" type="search" placeholder="Search your closet" autocomplete="off" />
        <label class="search-type-label" for="closet-search-type">Match</label>
        <select id="closet-search-type" aria-label="Search type">
          <option value="contains">Contains</option>
          <option value="starts-with">Starts with</option>
        </select>
        <button type="button" id="closet-tag-filter-button" class="search-tag-filter-button">Filter</button>
        <div id="closet-tag-filter-panel" class="search-tag-filter-panel hidden"></div>
      </div>
      <p id="closet-search-empty" class="search-empty hidden">No items match that search.</p>
      <div class="deck-grid"></div>
    </main>
    <div id="image-viewer" class="image-viewer" aria-hidden="true">
      <button type="button" class="image-viewer-close" aria-label="Close full-size image">×</button>
      <img id="viewer-image" src="" alt="Full-size clothing item" />
    </div>
    <div id="delete-confirmation" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="delete-confirmation-title">
      <div class="modal-content">
        <h2 id="delete-confirmation-title">Are you sure?</h2>
        <p>This will delete the category and all items inside it.</p>
        <div class="modal-actions">
          <button type="button" id="confirm-delete-button" class="danger">Yes I’m sure</button>
          <button type="button" id="cancel-delete-button">Nevermind</button>
        </div>
      </div>
    </div>
    <div id="add-category-modal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="add-category-title">
      <div class="modal-content">
        <h2 id="add-category-title">New category</h2>
        <label for="category-name-input">Category name</label>
        <input id="category-name-input" class="category-name-input" type="text" maxlength="40" placeholder="For example: Dresses" />
        <div class="modal-actions">
          <button type="button" id="cancel-category-button">Cancel</button>
          <button type="button" id="save-category-button">Add category</button>
        </div>
      </div>
    </div>
  `;

  addAuthControls();
  bindMainPageEvents();
  setEditMode(editMode);
  applyPendingSelection();
}

document.body.addEventListener("submit", (event) => {
  const form = event.target.closest(".item-form");
  if (!form) {
    return;
  }

  event.preventDefault();
  const deckName = form.dataset.deck;
  const textInput = form.querySelector("input[type='text']");
  const value = textInput ? textInput.value.trim() : "";

  if (!value || /^https?:\/\//i.test(value)) {
    return;
  }

  decks[deckName].push(value);
  saveDecks();
  renderDecks();
  form.reset();
});

document.addEventListener("click", (event) => {
  const collapseToggle = event.target.closest(".collapse-toggle");
  if (collapseToggle) {
    const deckName = collapseToggle.dataset.deck;
    collapsedDecks[deckName] = !collapsedDecks[deckName];
    saveDecks();
    renderDecks();
    return;
  }

  const deleteDeckButton = event.target.closest(".delete-deck-button");
  if (deleteDeckButton && editMode) {
    openDeleteConfirmation(deleteDeckButton.dataset.deck);
    return;
  }

  const favoriteToggle = event.target.closest(".favorite-toggle");
  if (favoriteToggle) {
    if (editMode) {
      return;
    }
    const deckName = favoriteToggle.dataset.deck;
    const index = Number(favoriteToggle.dataset.index);
    if (decks[deckName] && Number.isInteger(index)) {
      decks[deckName][index] = setItemFavorite(decks[deckName][index], !isItemFavorite(decks[deckName][index]));
      saveDecks();
      if (document.querySelector(".favorites-page")) {
        showFavoritesPage();
      } else {
        renderDecks();
      }
    }
    return;
  }

  const button = event.target.closest("button[data-deck]");
  if (button) {
    const deckName = button.dataset.deck;
    const index = Number(button.dataset.index);

    if (button.classList.contains("add-photo-button")) {
      savePendingImageTarget({ deck: deckName, index });
      showImagesPage();
      return;
    }

    if (button.classList.contains("swap-photo-button")) {
      const item = decks[deckName]?.[index];
      if (!isImageEntry(item) || !item.secondImage) {
        return;
      }

      touchGalleryImage(item, 0);
      touchGalleryImage(item.secondImage, 0);

      const previousPrimary = typeof item.src === "string"
        ? { src: item.src }
        : { imageId: item.imageId };
      const nextPrimary = typeof item.secondImage.src === "string"
        ? { src: item.secondImage.src }
        : { imageId: item.secondImage.imageId };
      decks[deckName][index] = { ...item, ...nextPrimary, secondImage: previousPrimary };
      saveDecks();
      renderDecks();
      return;
    }

    if (button.classList.contains("favorite-toggle")) {
      return;
    }

    if (button.classList.contains("favorite-item-details")) {
      return;
    }

    if (Number.isInteger(index) && decks[deckName]) {
      decks[deckName].splice(index, 1);
      saveDecks();
      renderDecks();
    }
    return;
  }

  const activeImageViewer = document.getElementById("image-viewer");
  const activeViewerImage = document.getElementById("viewer-image");
  if (event.target === activeViewerImage && viewerAlternateImageSrc) {
    const currentSource = activeViewerImage.src;
    activeViewerImage.src = viewerAlternateImageSrc;
    viewerAlternateImageSrc = currentSource;
    return;
  }
  if (event.target === activeImageViewer || event.target.closest(".image-viewer-close")) {
    closeViewer();
  }
});

function openViewer(src, alternateSrc = "") {
  const imageViewerElement = document.getElementById("image-viewer");
  const viewerImageElement = document.getElementById("viewer-image");
  if (!imageViewerElement || !viewerImageElement) {
    return;
  }
  viewerImageElement.src = src;
  viewerAlternateImageSrc = alternateSrc;
  imageViewerElement.classList.add("active");
  imageViewerElement.setAttribute("aria-hidden", "false");
}

function closeViewer() {
  const imageViewerElement = document.getElementById("image-viewer");
  const viewerImageElement = document.getElementById("viewer-image");
  if (!imageViewerElement || !viewerImageElement) {
    return;
  }
  imageViewerElement.classList.remove("active");
  imageViewerElement.setAttribute("aria-hidden", "true");
  viewerImageElement.src = "";
  viewerAlternateImageSrc = "";
}

function openOutfitItemNoteEditor(item, onSave) {
  if (!item || typeof onSave !== "function") {
    return;
  }

  const modal = document.createElement("div");
  modal.className = "item-details-modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.innerHTML = `
    <div class="item-details-content outfit-item-note-content">
      <button type="button" class="details-close-btn" aria-label="Close item note">×</button>
      <h2 class="outfit-item-note-title">Item note</h2>
      <form class="outfit-item-note-form">
        <label for="outfit-item-note-input">Reminder</label>
        <textarea id="outfit-item-note-input" rows="5" maxlength="500" placeholder="Wear this item as bracelet"></textarea>
        <div class="modal-actions">
          <button type="button" class="outfit-item-note-cancel">Cancel</button>
          <button type="submit">Save</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(modal);

  const textarea = modal.querySelector("#outfit-item-note-input");
  textarea.value = typeof item.note === "string" ? item.note : "";

  const close = () => modal.remove();
  modal.querySelector(".details-close-btn").addEventListener("click", close);
  modal.querySelector(".outfit-item-note-cancel").addEventListener("click", close);
  modal.querySelector(".outfit-item-note-form").addEventListener("submit", (event) => {
    event.preventDefault();
    onSave(textarea.value.trim());
    close();
  });
  modal.addEventListener("click", (event) => {
    if (event.target === modal) close();
  });
  textarea.focus();
}

function getOutfitItemNotePreview(note) {
  const preview = typeof note === "string" ? note.trim().replace(/\s+/g, " ") : "";
  return preview.length > 48 ? `${preview.slice(0, 47).trimEnd()}…` : preview;
}

async function openItemDetails(deckName, index, context = {}) {
  const item = decks[deckName]?.[index];
  if (item === undefined) return;

  const existingModal = document.getElementById("item-details-modal");
  if (existingModal) existingModal.remove();

  const primarySource = await getImageSource(item);
  const alternateSource = isImageEntry(item) && item.secondImage
    ? await getImageSource(item.secondImage)
    : "";
  let showingAlternate = false;

  const modal = document.createElement("div");
  modal.id = "item-details-modal";
  modal.className = "item-details-modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  const spawnButtonMarkup = primarySource || alternateSource
    ? '<button type="button" class="details-spawn-button" data-spawn-in-creator>Spawn in creator</button>'
    : "";
  modal.innerHTML = `
    <div class="item-details-content">
      <button type="button" class="details-nav-btn details-prev-btn" aria-label="Previous item">‹</button>
      <button type="button" class="details-close-btn" aria-label="Close item details">×</button>
      <button type="button" class="details-edit-btn" aria-label="Edit item details">Edit</button>
      <button type="button" class="details-nav-btn details-next-btn" aria-label="Next item">›</button>
      <div class="details-display">
        <img class="details-image${alternateSource ? " flippable" : ""}" alt="clothing item" />
        <div class="details-name-row"><h2 class="details-name"></h2><button type="button" class="details-favorite-heart" aria-label="Favorite item">♡</button></div>
        <div class="details-tags"></div>
        <p class="details-description"></p>
        ${spawnButtonMarkup}
      </div>
      <form class="details-edit-form hidden">
        <label for="details-name-input">Item name</label>
        <input id="details-name-input" type="text" maxlength="80" />
        <label for="details-description-input">Description</label>
        <textarea id="details-description-input" rows="4" maxlength="400" placeholder="Add notes about this item"></textarea>
        <div class="modal-actions">
          <button type="button" class="details-cancel-edit">Cancel</button>
          <button type="submit">Save</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(modal);

  const image = modal.querySelector(".details-image");
  const name = modal.querySelector(".details-name");
  const favoriteHeart = modal.querySelector(".details-favorite-heart");
  const description = modal.querySelector(".details-description");
  const tagsContainer = modal.querySelector(".details-tags");
  const display = modal.querySelector(".details-display");
  const spawnInCreatorButton = modal.querySelector(".details-spawn-button");
  const form = modal.querySelector(".details-edit-form");
  const itemHasPhoto = Boolean(primarySource || alternateSource);
  const editButton = modal.querySelector(".details-edit-btn");
  const nameInput = modal.querySelector("#details-name-input");
  const descriptionInput = modal.querySelector("#details-description-input");
  const isOutfitItemReadOnly = Boolean(context.outfitBoardIndex !== undefined || context.readOnlyOutfitItem);
  if (isOutfitItemReadOnly && editButton) {
    editButton.remove();
  }
  const close = () => modal.remove();
  const navigateDetails = (direction) => {
    const categoryItems = decks[deckName] || [];
    const eligibleItems = context.outfitBoardIndex === undefined
      ? categoryItems.map((item, itemIndex) => ({ item, itemIndex }))
      : categoryItems.map((item, itemIndex) => ({ item, itemIndex })).filter(({ item }) => isImageEntry(item) || isImageUrl(item) || isDataUrl(item));
    const filteredItems = context.favoriteOnly
      ? eligibleItems.filter(({ item }) => isItemFavorite(item))
      : eligibleItems;
    if (filteredItems.length < 2) return;
    const currentPosition = filteredItems.findIndex(({ itemIndex }) => itemIndex === index);
    const nextPosition = (currentPosition + direction + filteredItems.length) % filteredItems.length;
    const nextItemIndex = filteredItems[nextPosition].itemIndex;

    if (context.outfitBoardIndex !== undefined) {
      const currentBoardItem = outfitBoardItems[context.outfitBoardIndex];
      const nextItem = decks[deckName][nextItemIndex];
      outfitBoardItems[context.outfitBoardIndex] = {
        ...getOutfitSource(nextItem),
        name: getItemLabel(nextItem),
        deckName,
        itemIndex: nextItemIndex,
        x: currentBoardItem?.x ?? 40,
        y: currentBoardItem?.y ?? 12
      };
      saveOutfitBoard();
      context.renderBoard?.();
    }

    openItemDetails(deckName, nextItemIndex, context);
  };
  const refreshDetails = () => {
    const currentItem = decks[deckName]?.[index];
    name.textContent = getItemLabel(currentItem) || "Unnamed item";
    const favorite = isItemFavorite(currentItem);
    if (isIos()) {
      favoriteHeart.innerHTML = heartSvg();
      favoriteHeart.classList.toggle("filled", favorite);
    } else {
      favoriteHeart.textContent = favorite ? "♥" : "♡";
      favoriteHeart.classList.toggle("filled", favorite);
    }
    favoriteHeart.setAttribute("aria-label", favorite ? "Remove from favorites" : "Add to favorites");
    description.textContent = currentItem?.description || "";
    description.classList.toggle("hidden", !currentItem?.description);
    tagsContainer.replaceChildren();
    (currentItem?.tags || []).forEach((tag) => {
      const tagRow = document.createElement("span");
      tagRow.className = "item-tag removable-item-tag";
      const tagLabel = document.createElement("span");
      tagLabel.textContent = tag;
      if (isOutfitItemReadOnly) {
        tagRow.appendChild(tagLabel);
      } else {
        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.className = "remove-item-tag-button";
        removeButton.textContent = "×";
        removeButton.setAttribute("aria-label", `Remove ${tag} tag from item`);
        removeButton.addEventListener("click", () => {
          const latestItem = decks[deckName]?.[index];
          if (!latestItem || typeof latestItem !== "object") return;
          decks[deckName][index] = { ...latestItem, tags: (latestItem.tags || []).filter((itemTag) => itemTag !== tag) };
          saveDecks();
          refreshDetails();
          renderDecks();
        });
        tagRow.append(tagLabel, removeButton);
      }
      tagsContainer.appendChild(tagRow);
    });
    if (!isOutfitItemReadOnly) {
      const addTagButton = document.createElement("button");
      addTagButton.type = "button";
      addTagButton.className = "add-item-tag-button";
      addTagButton.textContent = "+";
      addTagButton.setAttribute("aria-label", "Add a tag to this item");
      tagsContainer.appendChild(addTagButton);
      addTagButton.addEventListener("click", () => {
        const picker = document.createElement("div");
        picker.className = "item-tag-picker";
        const availableTags = closetTags.filter((tag) => !(currentItem?.tags || []).includes(tag));
        if (!availableTags.length) {
          picker.textContent = closetTags.length ? "All tags are already added." : "Create tags from the Tags button first.";
        } else {
          availableTags.forEach((tag) => {
            const option = document.createElement("button");
            option.type = "button";
            option.textContent = tag;
            option.addEventListener("click", () => {
              const latestItem = decks[deckName]?.[index];
              if (!latestItem) return;
              const tags = Array.from(new Set([...(latestItem.tags || []), tag]));
              decks[deckName][index] = typeof latestItem === "string"
                ? { text: latestItem, tags }
                : { ...latestItem, tags };
              saveDecks();
              refreshDetails();
              renderDecks();
            });
            picker.appendChild(option);
          });
        }
        tagsContainer.appendChild(picker);
        addTagButton.remove();
      });
    }
  };

  if (primarySource) {
    image.src = primarySource;
  } else {
    image.classList.add("hidden");
  }
  refreshDetails();

  image.addEventListener("click", () => {
    if (!alternateSource) return;
    showingAlternate = !showingAlternate;
    image.src = showingAlternate ? alternateSource : primarySource;
  });

  modal.querySelector(".details-close-btn").addEventListener("click", close);
  if (spawnInCreatorButton && itemHasPhoto) {
    spawnInCreatorButton.addEventListener("click", () => {
      const currentItem = decks[deckName]?.[index];
      if (!currentItem) return;
      if (outfitBoardItems.length >= 10) {
        alert("An outfit can have up to 10 items.");
        return;
      }
      outfitBoardItems.push({
        ...getOutfitSource(currentItem),
        name: getItemLabel(currentItem),
        deckName,
        itemIndex: index,
        x: 40 + (outfitBoardItems.length % 4) * 18,
        y: 12 + Math.floor(outfitBoardItems.length / 4) * 24,
        scale: 1
      });
      saveOutfitBoard();
    });
  }
  favoriteHeart.addEventListener("click", () => {
    const currentItem = decks[deckName]?.[index];
    if (!currentItem) return;
    decks[deckName][index] = setItemFavorite(currentItem, !isItemFavorite(currentItem));
    saveDecks();
    refreshDetails();
    renderDecks();
  });
  modal.querySelector(".details-prev-btn").addEventListener("click", () => navigateDetails(-1));
  modal.querySelector(".details-next-btn").addEventListener("click", () => navigateDetails(1));
  modal.addEventListener("click", (event) => {
    if (event.target === modal) close();
  });
  if (editButton) {
    editButton.addEventListener("click", () => {
      const currentItem = decks[deckName]?.[index];
      nameInput.value = getItemLabel(currentItem);
      descriptionInput.value = currentItem?.description || "";
      display.classList.add("hidden");
      form.classList.remove("hidden");
      nameInput.focus();
    });
  }
  modal.querySelector(".details-cancel-edit").addEventListener("click", () => {
    form.classList.add("hidden");
    display.classList.remove("hidden");
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const currentItem = decks[deckName]?.[index];
    const nextName = nameInput.value.trim();
    const nextDescription = descriptionInput.value.trim();
    if (isImageEntry(currentItem)) {
      decks[deckName][index] = { ...currentItem, name: nextName, description: nextDescription };
    } else if (isTextObject(currentItem)) {
      decks[deckName][index] = { ...currentItem, text: nextName, description: nextDescription };
    } else {
      decks[deckName][index] = { text: nextName, description: nextDescription, favorite: isItemFavorite(currentItem) };
    }
    saveDecks();
    form.classList.add("hidden");
    display.classList.remove("hidden");
    refreshDetails();
    renderDecks();
  });
}

function openFavoriteOutfitDetails(outfitIndex) {
  const outfit = favoriteOutfits[outfitIndex];
  if (!outfit) return;
  const sourcePage = currentPage === "outfits" ? "outfits" : "favorites";
  const returnToSourcePage = () => {
    if (sourcePage === "outfits") {
      showOutfitsPage();
      return;
    }
    showFavoritesPage();
  };
  const modal = document.createElement("div");
  modal.className = "item-details-modal";
  modal.innerHTML = `
    <div class="item-details-content favorite-outfit-details">
      <button type="button" class="details-close-btn" aria-label="Close outfit details">×</button>
      <div class="favorite-outfit-header-actions">
        <button type="button" class="details-edit-btn" aria-label="Edit outfit name">Edit</button>
        <button type="button" class="favorite-outfit-delete-btn danger hidden" aria-label="Delete saved outfit">Delete outfit</button>
      </div>
      <p class="missing-outfit-message hidden" role="status"></p>
      <div class="favorite-outfit-display"><h2 class="favorite-outfit-details-name"></h2><div class="favorite-outfit-detail-items"></div></div>
      <form class="favorite-outfit-edit-form hidden"><label for="favorite-outfit-name-input">Outfit name</label><input id="favorite-outfit-name-input" type="text" maxlength="80" placeholder="Outfit name" /><div class="modal-actions"><button type="button" class="favorite-outfit-cancel">Cancel</button><button type="submit">Save</button></div></form>
    </div>`;
  document.body.appendChild(modal);
  const itemList = modal.querySelector(".favorite-outfit-detail-items");
  const nameHeading = modal.querySelector(".favorite-outfit-details-name");
  const display = modal.querySelector(".favorite-outfit-display");
  const editForm = modal.querySelector(".favorite-outfit-edit-form");
  const nameInput = modal.querySelector("#favorite-outfit-name-input");
  const missingMessage = modal.querySelector(".missing-outfit-message");
  const deleteOutfitButton = modal.querySelector(".favorite-outfit-delete-btn");
  const editButton = modal.querySelector(".details-edit-btn");
  const getOutfitName = () => favoriteOutfits[outfitIndex]?.name || `Outfit ${outfitIndex + 1}`;
  let isEditingOutfit = false;

  const updateCardName = () => {
    const cardName = document.querySelector(`.favorite-outfit-card[data-outfit-index="${outfitIndex}"] .favorite-outfit-name`);
    if (cardName) cardName.textContent = getOutfitName();
  };

  const setOutfitEditMode = (enabled) => {
    isEditingOutfit = enabled;
    deleteOutfitButton.hidden = !enabled;
    deleteOutfitButton.classList.toggle("hidden", !enabled);
    itemList.querySelectorAll(".favorite-outfit-item-remove").forEach((button) => {
      button.hidden = !enabled;
      button.classList.toggle("hidden", !enabled);
    });

    display.hidden = false;
    display.classList.remove("hidden");
    display.style.display = "block";
    itemList.hidden = false;
    itemList.classList.remove("hidden");
    itemList.style.display = "grid";
    editForm.classList.toggle("hidden", !enabled);
    editForm.hidden = !enabled;
    editForm.style.display = enabled ? "flex" : "none";

    if (enabled) {
      nameInput.value = favoriteOutfits[outfitIndex].name || "";
      nameInput.focus();
    }
  };

  const renderItems = () => {
    itemList.innerHTML = "";
    const { availableItems, missingCount } = getOutfitAvailability(outfit);
    missingMessage.textContent = getOutfitMissingMessage(missingCount);
    missingMessage.classList.toggle("hidden", missingCount === 0);
    if (!availableItems.length) {
      const emptyMessage = document.createElement("p");
      emptyMessage.className = "empty-message";
      emptyMessage.textContent = outfit.items.length ? "No saved items are available in your closet." : "This outfit is empty.";
      itemList.appendChild(emptyMessage);
      return;
    }

    availableItems.forEach(({ item, itemPosition }) => {
      const itemRow = document.createElement("div");
      itemRow.className = "favorite-outfit-detail-item";
      const image = document.createElement("img");
      image.alt = item.name || "outfit item";
      hydrateStoredImage(image, getOutfitSource(item));
      const label = document.createElement("span");
      label.className = "favorite-outfit-item-name";
      label.textContent = item.name || "Unnamed item";
      const itemInfo = document.createElement("span");
      itemInfo.className = "favorite-outfit-item-info";
      const notePreview = document.createElement("span");
      notePreview.className = "outfit-item-note-preview";
      notePreview.textContent = getOutfitItemNotePreview(item.note);
      notePreview.hidden = !notePreview.textContent;
      itemInfo.append(label, notePreview);

      const updateItemNote = (nextNote) => {
        item.note = nextNote;
        saveFavoriteOutfits();
        notePreview.textContent = getOutfitItemNotePreview(nextNote);
        notePreview.hidden = !notePreview.textContent;
        noteButton.textContent = nextNote ? "Edit note" : "Add note";
        noteButton.setAttribute("aria-label", `${nextNote ? "Edit" : "Add"} note for ${label.textContent}`);
      };

      const removeItemButton = document.createElement("button");
      removeItemButton.type = "button";
      removeItemButton.className = "favorite-outfit-item-remove hidden";
      removeItemButton.textContent = "×";
      removeItemButton.setAttribute("aria-label", `Remove ${label.textContent} from outfit`);
      removeItemButton.addEventListener("click", () => {
        outfit.items.splice(itemPosition, 1);
        saveFavoriteOutfits();

        if (!outfit.items.length) {
          favoriteOutfits.splice(outfitIndex, 1);
          saveFavoriteOutfits();
          modal.remove();
          returnToSourcePage();
          return;
        }

        updateCardName();
        renderOutfitCardPreview();
        renderItems();
      });

      const noteButton = document.createElement("button");
      noteButton.type = "button";
      noteButton.className = "favorite-outfit-item-note";
      noteButton.textContent = item.note ? "Edit note" : "Add note";
      noteButton.setAttribute("aria-label", `${item.note ? "Edit" : "Add"} note for ${label.textContent}`);
      noteButton.addEventListener("click", (event) => {
        event.stopPropagation();
        openOutfitItemNoteEditor(item, updateItemNote);
      });

      itemRow.addEventListener("click", (event) => {
        if (event.target.closest(".favorite-outfit-item-remove, .favorite-outfit-item-note")) return;
        const reference = findOutfitItemReference(item);
        if (reference) {
          openItemDetails(reference.deckName, reference.itemIndex, { readOnlyOutfitItem: true });
        }
      });
      itemRow.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        openOutfitItemNoteEditor(item, updateItemNote);
      });
      itemRow.append(image, itemInfo, noteButton, removeItemButton);
      itemList.appendChild(itemRow);
    });
  };

  const renderOutfitCardPreview = () => {
    const card = document.querySelector(`.favorite-outfit-card[data-outfit-index="${outfitIndex}"]`);
    if (!card) return;
    const collage = card.querySelector(".favorite-outfit-collage");
    if (!collage) return;
    collage.innerHTML = "";
    (favoriteOutfits[outfitIndex]?.items || []).slice(0, 4).forEach((item) => {
      const image = document.createElement("img");
      image.alt = item.name || "outfit item";
      hydrateStoredImage(image, getOutfitSource(item));
      collage.appendChild(image);
    });
  };

  nameHeading.textContent = getOutfitName();
  renderItems();
  setOutfitEditMode(false);

  const close = () => modal.remove();
  modal.querySelector(".details-close-btn").addEventListener("click", close);
  editButton.addEventListener("click", () => {
    editButton.hidden = true;
    editButton.classList.add("hidden");
    display.classList.remove("hidden");
    itemList.classList.remove("hidden");
    editForm.classList.remove("hidden");
    editForm.hidden = false;
    setOutfitEditMode(true);
  });
  modal.querySelector(".favorite-outfit-cancel").addEventListener("click", () => {
    editButton.hidden = false;
    editButton.classList.remove("hidden");
    display.classList.remove("hidden");
    itemList.classList.remove("hidden");
    editForm.classList.add("hidden");
    editForm.hidden = true;
    setOutfitEditMode(false);
  });
  deleteOutfitButton.addEventListener("click", () => {
    if (!window.confirm("Delete this saved outfit?")) return;
    if (favoriteOutfits[outfitIndex]?.id === window.lastSpawnedOutfitRef?.id) {
      window.lastSpawnedOutfitRef = null;
    }
    favoriteOutfits.splice(outfitIndex, 1);
    saveFavoriteOutfits();
    modal.remove();
    returnToSourcePage();
  });
  editForm.addEventListener("submit", (event) => {
    event.preventDefault();
    favoriteOutfits[outfitIndex].name = nameInput.value.trim();
    saveFavoriteOutfits();
    nameHeading.textContent = getOutfitName();
    updateCardName();
    editButton.hidden = false;
    editButton.classList.remove("hidden");
    display.classList.remove("hidden");
    itemList.classList.remove("hidden");
    editForm.classList.add("hidden");
    editForm.hidden = true;
    setOutfitEditMode(false);
  });
  modal.addEventListener("click", (event) => { if (event.target === modal) close(); });
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeViewer();
  }
});

function getOutfitSource(item) {
  if (typeof item === "string") {
    return { src: item };
  }
  return item.imageId ? { imageId: item.imageId } : { src: item.src };
}

function getOutfitAvailability(outfit) {
  const items = Array.isArray(outfit.items) ? outfit.items : [];
  const availableItems = items
    .map((item, itemPosition) => ({
      item: typeof item === "string" ? { src: item } : item,
      itemPosition
    }))
    .filter(({ item }) => findOutfitItemReference(item));
  return { availableItems, missingCount: items.length - availableItems.length };
}

function getOutfitMissingMessage(missingCount) {
  if (!missingCount) return "";
  return missingCount === 1 ? "Missing an item" : `Missing (${missingCount}) items`;
}

function findOutfitItemReference(boardItem) {
  const matchesClosetItem = (item) => {
    if (typeof item === "string") return item === boardItem.src;
    if (!item || typeof item !== "object") return false;
    return (boardItem.imageId && item.imageId === boardItem.imageId) || (boardItem.src && item.src === boardItem.src);
  };

  if (typeof boardItem.deckName === "string" && Number.isInteger(boardItem.itemIndex) && matchesClosetItem(decks[boardItem.deckName]?.[boardItem.itemIndex])) {
    return { deckName: boardItem.deckName, itemIndex: boardItem.itemIndex };
  }

  for (const deckName of deckNames) {
    const itemIndex = decks[deckName].findIndex(matchesClosetItem);
    if (itemIndex >= 0) return { deckName, itemIndex };
  }
  return null;
}

function showOutfitMaker() {
  currentPage = "outfit-maker";
  document.body.innerHTML = `
    <div class="top-buttons">
      <button type="button" id="menu-button" class="page-switch menu-button" aria-label="Open menu">☰</button>
      <button type="button" id="page-back-button" class="page-switch" aria-label="Back">←</button>
    </div>
    <div id="sidebar-backdrop" class="sidebar-backdrop hidden"></div>
    <aside id="sidebar" class="sidebar hidden" aria-hidden="true">
      <button type="button" id="sidebar-close" class="sidebar-close" aria-label="Close menu">×</button>
      <nav class="sidebar-nav" aria-label="Page options">
        <button type="button" id="menu-closet" class="sidebar-item">The Closet</button>
        <button type="button" id="menu-favorites" class="sidebar-item">Favorites</button>
        <button type="button" id="menu-outfits" class="sidebar-item">Outfits</button>
        <button type="button" id="menu-gallery" class="sidebar-item">The Image Gallery</button>
      </nav>
    </aside>
    <main class="outfit-maker-page">
      <div class="outfit-title-row">
        <h2>Outfit Maker</h2>
        <button type="button" id="favorite-outfit-button">Save outfit</button>
        <div class="outfit-action-group">
          <button type="button" id="outfits-menu-button" class="outfits-menu-button" aria-expanded="false">Outfits</button>
          <div id="saved-outfits-menu" class="saved-outfits-menu hidden" role="menu" aria-label="Saved outfits menu"></div>
        </div>
        <button type="button" id="clear-outfit-button" class="clear-outfit-button" aria-label="Clear outfit board">Clear</button>
        <button type="button" id="add-outfit-button" aria-label="Add clothing item">+</button>
      </div>
      <p id="missing-outfit-message" class="missing-outfit-message hidden" role="status"></p>
      <p id="outfit-help" class="outfit-help" aria-live="polite"></p>
      <div id="outfit-display" class="outfit-display">
        <p class="outfit-empty-message">Add up to 10 clothing items to build an outfit.</p>
      </div>
    </main>
  `;

  addAuthControls();
  const display = document.getElementById("outfit-display");
  const outfitHelp = document.getElementById("outfit-help");
  const missingOutfitMessage = document.getElementById("missing-outfit-message");
  if (outfitHelp) {
    outfitHelp.textContent = getOutfitMakerInstructions();
  }
  const menuOutfits = document.getElementById("menu-outfits");
  const outfitsMenuButton = document.getElementById("outfits-menu-button");
  const outfitsMenu = document.getElementById("saved-outfits-menu");

  const closeOutfitsMenu = () => {
    if (!outfitsMenu) return;
    outfitsMenu.classList.add("hidden");
    outfitsMenuButton?.setAttribute("aria-expanded", "false");
  };

  const renderOutfitsMenu = () => {
    if (!outfitsMenu) return;
    const orderedOutfits = getOrderedSavedOutfits();
    if (!orderedOutfits.length) {
      outfitsMenu.innerHTML = '<button type="button" class="saved-outfit-option empty" disabled>No saved outfits yet</button>';
      return;
    }

    outfitsMenu.innerHTML = orderedOutfits.map((outfit, index) => {
      const actualIndex = favoriteOutfits.indexOf(outfit);
      const displayName = outfit.name?.trim() || `Outfit ${actualIndex + 1}`;
      const favoritePrefix = outfit.favorite ? "❤ " : "";
      return `
        <button type="button" class="saved-outfit-option" data-outfit-index="${actualIndex}" role="menuitem">
          <span class="saved-outfit-label">${favoritePrefix}${escapeHtmlAttribute(displayName)}</span>
        </button>
      `;
    }).join("");

    outfitsMenu.querySelectorAll(".saved-outfit-option").forEach((button) => {
      button.addEventListener("click", () => {
        const outfitIndex = Number(button.dataset.outfitIndex);
        const chosenOutfit = favoriteOutfits[outfitIndex];
        if (!chosenOutfit || !Array.isArray(chosenOutfit.items) || !chosenOutfit.items.length) {
          return;
        }

        const { availableItems, missingCount } = getOutfitAvailability(chosenOutfit);
        outfitBoardItems = availableItems.map(({ item }, itemIndex) => ({
          ...item,
          x: Number.isFinite(Number(item.x)) ? Number(item.x) : 12 + (itemIndex % 4) * 22,
          y: Number.isFinite(Number(item.y)) ? Number(item.y) : 12 + Math.floor(itemIndex / 4) * 28,
          scale: Number(item.scale) || 1
        }));
        missingOutfitMessage.textContent = getOutfitMissingMessage(missingCount);
        missingOutfitMessage.classList.toggle("hidden", missingCount === 0);
        window.lastSpawnedOutfitRef = {
          id: chosenOutfit.id,
          index: outfitIndex,
          name: chosenOutfit.name || `Outfit ${outfitIndex + 1}`
        };
        saveOutfitBoard();
        closeOutfitsMenu();
        renderBoard();
      });
    });
  };

  outfitsMenuButton?.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!outfitsMenu) return;
    const willOpen = outfitsMenu.classList.contains("hidden");
    outfitsMenu.classList.toggle("hidden", !willOpen);
    outfitsMenuButton.setAttribute("aria-expanded", String(willOpen));
    if (willOpen) {
      renderOutfitsMenu();
    }
  });

  document.addEventListener("click", (event) => {
    const clickedInMenu = outfitsMenu?.contains(event.target);
    const clickedOnToggle = outfitsMenuButton?.contains(event.target);
    if (!clickedInMenu && !clickedOnToggle) {
      closeOutfitsMenu();
    }
  });
  let activeOutfitDrag = null;
  display.addEventListener("pointermove", (event) => {
    if (!activeOutfitDrag || event.buttons !== 0) return;
    const card = activeOutfitDrag.card;
    const bounds = display.getBoundingClientRect();
    const left = Math.max(0, Math.min(display.clientWidth - card.offsetWidth, event.clientX - bounds.left - card.offsetWidth / 2));
    const top = Math.max(0, Math.min(display.clientHeight - card.offsetHeight, event.clientY - bounds.top - card.offsetHeight / 2));
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
    outfitBoardItems[activeOutfitDrag.index].x = left / display.clientWidth * 100;
    outfitBoardItems[activeOutfitDrag.index].y = top / display.clientHeight * 100;
    saveOutfitBoard();
  });
  const renderBoard = () => {
    display.querySelectorAll(".outfit-item").forEach((element) => element.remove());
    display.querySelector(".outfit-empty-message")?.classList.toggle("hidden", outfitBoardItems.length > 0);
    outfitBoardItems.forEach((boardItem, index) => {
      const itemReference = findOutfitItemReference(boardItem);
      if (itemReference && (boardItem.deckName !== itemReference.deckName || boardItem.itemIndex !== itemReference.itemIndex)) {
        boardItem.deckName = itemReference.deckName;
        boardItem.itemIndex = itemReference.itemIndex;
        saveOutfitBoard();
      }
      const card = document.createElement("div");
      card.className = "outfit-item";
      card.style.left = `${boardItem.x ?? 40 + (index % 4) * 22}%`;
      card.style.top = `${boardItem.y ?? 12 + Math.floor(index / 4) * 30}%`;
      card.dataset.index = index;
      const image = document.createElement("img");
      image.alt = boardItem.name || "clothing item";
      const imageScale = Math.min(2.5, Math.max(0.5, Number(boardItem.scale) || 1));
      image.style.width = `${100 * imageScale}px`;
      image.style.height = `${100 * imageScale}px`;
      hydrateStoredImage(image, getOutfitSource(boardItem));
      const itemLabel = document.createElement("span");
      itemLabel.className = "item-label";
      const itemName = document.createElement("span");
      itemName.textContent = boardItem.name || "Unnamed item";
      const notePreview = document.createElement("span");
      notePreview.className = "outfit-item-note-preview";
      notePreview.textContent = getOutfitItemNotePreview(boardItem.note);
      notePreview.hidden = !notePreview.textContent;
      itemLabel.append(itemName, notePreview);
      const updateItemNote = (nextNote) => {
        outfitBoardItems[index].note = nextNote;
        saveOutfitBoard();
        notePreview.textContent = getOutfitItemNotePreview(nextNote);
        notePreview.hidden = !notePreview.textContent;
        noteButton.setAttribute("aria-label", `${nextNote ? "Edit" : "Add"} note for ${boardItem.name || "outfit item"}`);
        noteButton.title = nextNote ? "Edit item note" : "Add item note";
      };
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-outfit-item";
      remove.textContent = "×";
      remove.setAttribute("aria-label", "Remove item from outfit");
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        outfitBoardItems.splice(index, 1);
        if (!outfitBoardItems.length) {
          window.lastSpawnedOutfitRef = null;
        }
        saveOutfitBoard();
        renderBoard();
      });
      const resizeControls = document.createElement("div");
      resizeControls.className = "outfit-resize-controls";
      const noteButton = document.createElement("button");
      noteButton.type = "button";
      noteButton.className = "outfit-item-note-button";
      noteButton.textContent = "✎";
      noteButton.setAttribute("aria-label", `${boardItem.note ? "Edit" : "Add"} note for ${boardItem.name || "outfit item"}`);
      noteButton.title = boardItem.note ? "Edit item note" : "Add item note";
      noteButton.addEventListener("click", (event) => {
        event.stopPropagation();
        openOutfitItemNoteEditor(boardItem, updateItemNote);
      });
      const shrinkButton = document.createElement("button");
      shrinkButton.type = "button";
      shrinkButton.className = "resize-outfit-item";
      shrinkButton.textContent = "−";
      shrinkButton.setAttribute("aria-label", "Make item smaller");
      const growButton = document.createElement("button");
      growButton.type = "button";
      growButton.className = "resize-outfit-item";
      growButton.textContent = "+";
      growButton.setAttribute("aria-label", "Make item larger");
      const resizeItem = (amount) => {
        const currentScale = Number(outfitBoardItems[index].scale) || 1;
        outfitBoardItems[index].scale = Math.round(Math.min(2.5, Math.max(0.5, currentScale + amount)) * 10) / 10;
        saveOutfitBoard();
        renderBoard();
      };
      shrinkButton.addEventListener("click", (event) => { event.stopPropagation(); resizeItem(-0.1); });
      growButton.addEventListener("click", (event) => { event.stopPropagation(); resizeItem(0.1); });
      resizeControls.append(noteButton, shrinkButton, growButton);
      card.append(image, itemLabel, resizeControls, remove);
      let dragStart = null;
      let wasAlreadyMoving = false;
      let movedDuringTap = false;
      let touchStart = null;
      let movedDuringTouch = false;

      const saveCardPosition = () => {
        outfitBoardItems[index].x = Number.parseFloat(card.style.left) / display.clientWidth * 100;
        outfitBoardItems[index].y = Number.parseFloat(card.style.top) / display.clientHeight * 100;
        saveOutfitBoard();
      };

      const openBoardItemDetails = () => {
        const reference = findOutfitItemReference(boardItem);
        if (reference) {
          openItemDetails(reference.deckName, reference.itemIndex, { outfitBoardIndex: index, renderBoard });
        }
      };

      const moveCardTo = (left, top) => {
        const maxLeft = Math.max(0, display.clientWidth - card.offsetWidth);
        const maxTop = Math.max(0, display.clientHeight - card.offsetHeight);
        card.style.left = `${Math.max(0, Math.min(maxLeft, left))}px`;
        card.style.top = `${Math.max(0, Math.min(maxTop, top))}px`;
      };

      card.addEventListener("pointerdown", (event) => {
        if (event.target.closest("button")) return;
        if (event.pointerType === "touch") {
          // A short touch opens details; moving more than a few pixels starts a drag.
          touchStart = { x: event.clientX, y: event.clientY, left: card.offsetLeft, top: card.offsetTop };
          movedDuringTouch = false;
          card.setPointerCapture(event.pointerId);
          return;
        }
        if (event.button === 0) {
          openBoardItemDetails();
          return;
        }
        if (event.button !== 2) return;
        if (activeOutfitDrag && activeOutfitDrag.card !== card) return;
        wasAlreadyMoving = Boolean(activeOutfitDrag);
        movedDuringTap = false;
        if (!activeOutfitDrag) {
          activeOutfitDrag = { card, index };
          card.classList.add("outfit-item-moving");
        }
        dragStart = { x: event.clientX, y: event.clientY, left: card.offsetLeft, top: card.offsetTop };
        card.setPointerCapture(event.pointerId);
      });
      card.addEventListener("pointermove", (event) => {
        if (event.pointerType === "touch" && touchStart) {
          const horizontalMove = event.clientX - touchStart.x;
          const verticalMove = event.clientY - touchStart.y;
          if (!movedDuringTouch && Math.hypot(horizontalMove, verticalMove) < 8) return;
          movedDuringTouch = true;
          event.preventDefault();
          moveCardTo(touchStart.left + horizontalMove, touchStart.top + verticalMove);
          return;
        }
        if (!dragStart || !activeOutfitDrag || activeOutfitDrag.card !== card) return;
        movedDuringTap = true;
        moveCardTo(dragStart.left + event.clientX - dragStart.x, dragStart.top + event.clientY - dragStart.y);
      });
      card.addEventListener("pointerup", (event) => {
        if (event.pointerType === "touch" && touchStart) {
          const wasDragged = movedDuringTouch;
          touchStart = null;
          movedDuringTouch = false;
          if (wasDragged) saveCardPosition();
          else openBoardItemDetails();
          return;
        }
        if (!dragStart) return;
        if (movedDuringTap) {
          saveCardPosition();
        } else if (wasAlreadyMoving) {
          activeOutfitDrag = null;
          card.classList.remove("outfit-item-moving");
        }
        dragStart = null;
      });
      card.addEventListener("pointercancel", () => {
        touchStart = null;
        movedDuringTouch = false;
        dragStart = null;
      });
      card.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        openOutfitItemNoteEditor(outfitBoardItems[index], updateItemNote);
      });
      display.appendChild(card);
    });
  };

  const openPicker = () => {
    if (outfitBoardItems.length >= 10) {
      alert("An outfit can have up to 10 items.");
      return;
    }
    const modal = document.createElement("div");
    modal.className = "modal";
    modal.innerHTML = `<div class="modal-content outfit-picker-content"><h2>Add an item</h2><label for="outfit-category-select">Category</label><select id="outfit-category-select"></select><div id="outfit-item-choices" class="outfit-item-choices"></div><div class="modal-actions"><button type="button" class="outfit-picker-close">Cancel</button></div></div>`;
    document.body.appendChild(modal);
    const categorySelect = modal.querySelector("#outfit-category-select");
    deckNames.forEach((deckName) => {
      const option = document.createElement("option");
      option.value = deckName;
      option.textContent = formatCategoryName(deckName);
      categorySelect.appendChild(option);
    });
    const choices = modal.querySelector("#outfit-item-choices");
    const renderChoices = () => {
      choices.replaceChildren();
      const imageItems = decks[categorySelect.value].map((item, index) => ({ item, index })).filter(({ item }) => isImageEntry(item) || isImageUrl(item) || isDataUrl(item));
      if (!imageItems.length) {
        choices.textContent = "This category has no items with images.";
        return;
      }
      imageItems.forEach(({ item, index }) => {
        const choice = document.createElement("button");
        choice.type = "button";
        choice.className = "outfit-item-choice";
        const image = document.createElement("img");
        image.alt = getItemLabel(item) || "clothing item";
        hydrateStoredImage(image, item);
        const label = document.createElement("span");
        label.textContent = getItemLabel(item) || "Unnamed item";
        choice.append(image, label);
        choice.addEventListener("click", () => {
          const source = getOutfitSource(item);
          outfitBoardItems.push({ ...source, name: getItemLabel(item), deckName: categorySelect.value, itemIndex: index, x: 40, y: 12 });
          saveOutfitBoard();
          modal.remove();
          renderBoard();
        });
        choices.appendChild(choice);
      });
    };
    categorySelect.addEventListener("change", renderChoices);
    modal.querySelector(".outfit-picker-close").addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (event) => { if (event.target === modal) modal.remove(); });
    renderChoices();
  };
  document.getElementById("add-outfit-button").addEventListener("click", openPicker);
  document.getElementById("clear-outfit-button").addEventListener("click", () => {
    if (!outfitBoardItems.length) {
      return;
    }
    outfitBoardItems = [];
    window.lastSpawnedOutfitRef = null;
    missingOutfitMessage.textContent = "";
    missingOutfitMessage.classList.add("hidden");
    saveOutfitBoard();
    renderBoard();
  });
  const saveOutfitAsNew = () => {
    favoriteOutfits.push({
      id: crypto.randomUUID(),
      favorite: false,
      items: outfitBoardItems.map((item) => ({ ...item }))
    });
    saveFavoriteOutfits();
    alert("Outfit saved to Outfits.");
    showOutfitsPage();
  };
  const saveOutfitAsLastSpawned = () => {
    if (!window.lastSpawnedOutfitRef) {
      saveOutfitAsNew();
      return;
    }
    const outfitIndex = favoriteOutfits.findIndex((outfit) => outfit.id === window.lastSpawnedOutfitRef.id);
    if (outfitIndex === -1) {
      saveOutfitAsNew();
      return;
    }
    favoriteOutfits[outfitIndex] = {
      ...favoriteOutfits[outfitIndex],
      items: outfitBoardItems.map((item) => ({ ...item })),
      name: favoriteOutfits[outfitIndex].name || window.lastSpawnedOutfitRef.name || `Outfit ${outfitIndex + 1}`
    };
    saveFavoriteOutfits();
    alert(`Saved changes to ${window.lastSpawnedOutfitRef.name || "your outfit"}.`);
    showOutfitsPage();
  };
  const handleSaveOutfit = () => {
    if (!outfitBoardItems.length) {
      alert("Add at least one item before saving an outfit.");
      return;
    }
    if (!isLastSpawnedOutfitStillValid()) {
      saveOutfitAsNew();
      return;
    }
    const outfitIndex = favoriteOutfits.findIndex((outfit) => outfit.id === window.lastSpawnedOutfitRef.id);
    const outfitExists = outfitIndex >= 0;
    if (!outfitExists) {
      window.lastSpawnedOutfitRef = null;
      saveOutfitAsNew();
      return;
    }
    const modal = document.createElement("div");
    modal.className = "modal";
    modal.innerHTML = `
      <div class="modal-content" style="max-width: 360px;">
        <h2>Save outfit</h2>
        <div class="modal-actions" style="display: flex; flex-direction: column; gap: 0.5rem; margin-top: 1rem;">
          <button type="button" id="save-as-new-button">Save as new outfit</button>
          <button type="button" id="save-as-last-button">Save as ${escapeHtmlAttribute(window.lastSpawnedOutfitRef.name || "last outfit")}</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector("#save-as-new-button").addEventListener("click", () => {
      modal.remove();
      saveOutfitAsNew();
    });
    modal.querySelector("#save-as-last-button").addEventListener("click", () => {
      modal.remove();
      saveOutfitAsLastSpawned();
    });
    modal.addEventListener("click", (event) => {
      if (event.target === modal) {
        modal.remove();
      }
    });
  };
  document.getElementById("favorite-outfit-button").addEventListener("click", handleSaveOutfit);
  const sidebar = document.getElementById("sidebar");
  const backdrop = document.getElementById("sidebar-backdrop");
  document.getElementById("menu-button").addEventListener("click", () => { sidebar.classList.remove("hidden"); backdrop.classList.remove("hidden"); });
  document.getElementById("sidebar-close").addEventListener("click", () => { sidebar.classList.add("hidden"); backdrop.classList.add("hidden"); });
  backdrop.addEventListener("click", () => { sidebar.classList.add("hidden"); backdrop.classList.add("hidden"); });
  document.getElementById("menu-closet").addEventListener("click", showMainPage);
  document.getElementById("menu-favorites").addEventListener("click", showFavoritesPage);
  if (menuOutfits) {
    menuOutfits.addEventListener("click", () => {
      document.getElementById("sidebar")?.classList.add("hidden");
      document.getElementById("sidebar-backdrop")?.classList.add("hidden");
      showOutfitsPage();
    });
  }
  document.getElementById("menu-gallery").addEventListener("click", showImagesPage);
  document.getElementById("page-back-button").addEventListener("click", showMainPage);
  renderBoard();
}

function showBlankPage(message) {
  document.body.innerHTML = `
    <div class="top-buttons">
      <button type="button" id="menu-button" class="page-switch menu-button" aria-label="Open menu">☰</button>
      <button type="button" id="page-back-button" class="page-switch" aria-label="Back">←</button>
    </div>
    <div id="sidebar-backdrop" class="sidebar-backdrop hidden"></div>
    <aside id="sidebar" class="sidebar hidden" aria-hidden="true">
      <button type="button" id="sidebar-close" class="sidebar-close" aria-label="Close menu">×</button>
      <nav class="sidebar-nav" aria-label="Page options">
        <button type="button" id="menu-closet" class="sidebar-item">The Closet</button>
        <button type="button" id="menu-favorites" class="sidebar-item">Favorites</button>
        <button type="button" id="menu-outfits" class="sidebar-item">Outfits</button>
        <button type="button" id="menu-gallery" class="sidebar-item">The Image Gallery</button>
      </nav>
    </aside>
    <div class="blank-page">
      ${message ? `<p>${message}</p>` : ""}
    </div>
  `;

  addAuthControls();
  const menuButton = document.getElementById("menu-button");
  const pageBackButton = document.getElementById("page-back-button");
  const sidebar = document.getElementById("sidebar");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const sidebarClose = document.getElementById("sidebar-close");
  const menuCloset = document.getElementById("menu-closet");
  const menuFavorites = document.getElementById("menu-favorites");
  const menuOutfits = document.getElementById("menu-outfits");
  const menuGallery = document.getElementById("menu-gallery");

  const openSidebar = () => {
    sidebar.classList.remove("hidden");
    sidebarBackdrop.classList.remove("hidden");
    sidebar.setAttribute("aria-hidden", "false");
  };

  const closeSidebar = () => {
    sidebar.classList.add("hidden");
    sidebarBackdrop.classList.add("hidden");
    sidebar.setAttribute("aria-hidden", "true");
  };

  if (menuButton) {
    menuButton.addEventListener("click", openSidebar);
  }

  if (sidebarClose) {
    sidebarClose.addEventListener("click", closeSidebar);
  }

  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener("click", closeSidebar);
  }

  if (menuCloset) {
    menuCloset.addEventListener("click", () => {
      showMainPage();
    });
  }

  if (menuFavorites) {
    menuFavorites.addEventListener("click", () => {
      closeSidebar();
      showFavoritesPage();
    });
  }

  if (menuOutfits) {
    menuOutfits.addEventListener("click", () => {
      closeSidebar();
      showOutfitsPage();
    });
  }

  if (menuGallery) {
    menuGallery.addEventListener("click", () => {
      closeSidebar();
      showImagesPage();
    });
  }

  if (pageBackButton) {
    pageBackButton.addEventListener("click", () => {
      showMainPage();
    });
  }
}

function showAccountPage() {
  currentPage = "account";
  showBlankPage("");
  const themeGrid = Array.from({ length: 21 }, (_, index) => {
    const row = Math.floor(index / 3) + 1;
    const column = (index % 3) + 1;
    if (index === 0) {
      return `<button type="button" class="theme-swatch theme-swatch-light" data-color-theme="light" aria-label="Light theme" aria-pressed="${loadColorTheme() === "light"}"></button>`;
    }
    if (index === 1) {
      return `<button type="button" class="theme-swatch theme-swatch-dark-mode" data-color-theme="dark" aria-label="Dark mode" aria-pressed="${loadColorTheme() === "dark"}"></button>`;
    }
    if (index === 2) {
      return `<button type="button" class="theme-swatch theme-swatch-gray" data-color-theme="gray" aria-label="Gray theme" aria-pressed="${loadColorTheme() === "gray"}"></button>`;
    }
    if (index === 3) {
      return `<button type="button" class="theme-swatch theme-swatch-bright-red" data-color-theme="bright-red" aria-label="Bright red theme" aria-pressed="${loadColorTheme() === "bright-red"}"></button>`;
    }
    if (index === 4) {
      return `<button type="button" class="theme-swatch theme-swatch-dark-red" data-color-theme="dark-red" aria-label="Dark red theme" aria-pressed="${loadColorTheme() === "dark-red"}"></button>`;
    }
    if (index === 5) {
      return `<button type="button" class="theme-swatch theme-swatch-pastel-red" data-color-theme="pastel-red" aria-label="Pastel red theme" aria-pressed="${loadColorTheme() === "pastel-red"}"></button>`;
    }
    if (index === 6) {
      return `<button type="button" class="theme-swatch theme-swatch-bright-orange" data-color-theme="bright-orange" aria-label="Bright orange theme" aria-pressed="${loadColorTheme() === "bright-orange"}"></button>`;
    }
    if (index === 7) {
      return `<button type="button" class="theme-swatch theme-swatch-dark-orange" data-color-theme="dark-orange" aria-label="Dark orange theme" aria-pressed="${loadColorTheme() === "dark-orange"}"></button>`;
    }
    if (index === 8) {
      return `<button type="button" class="theme-swatch theme-swatch-pastel-orange" data-color-theme="pastel-orange" aria-label="Pastel orange theme" aria-pressed="${loadColorTheme() === "pastel-orange"}"></button>`;
    }
    if (index === 9) {
      return `<button type="button" class="theme-swatch theme-swatch-bright-yellow" data-color-theme="bright-yellow" aria-label="Bright yellow theme" aria-pressed="${loadColorTheme() === "bright-yellow"}"></button>`;
    }
    if (index === 10) {
      return `<button type="button" class="theme-swatch theme-swatch-dark-yellow" data-color-theme="dark-yellow" aria-label="Dark yellow theme" aria-pressed="${loadColorTheme() === "dark-yellow"}"></button>`;
    }
    if (index === 11) {
      return `<button type="button" class="theme-swatch theme-swatch-pastel-yellow" data-color-theme="pastel-yellow" aria-label="Pastel yellow theme" aria-pressed="${loadColorTheme() === "pastel-yellow"}"></button>`;
    }
    if (index === 12) {
      return `<button type="button" class="theme-swatch theme-swatch-bright-green" data-color-theme="bright-green" aria-label="Bright green theme" aria-pressed="${loadColorTheme() === "bright-green"}"></button>`;
    }
    if (index === 13) {
      return `<button type="button" class="theme-swatch theme-swatch-dark-green" data-color-theme="dark-green" aria-label="Dark green theme" aria-pressed="${loadColorTheme() === "dark-green"}"></button>`;
    }
    if (index === 14) {
      return `<button type="button" class="theme-swatch theme-swatch-pastel-green" data-color-theme="pastel-green" aria-label="Pastel green theme" aria-pressed="${loadColorTheme() === "pastel-green"}"></button>`;
    }
    if (index === 15) {
      return `<button type="button" class="theme-swatch theme-swatch-bright-blue" data-color-theme="bright-blue" aria-label="Bright blue theme" aria-pressed="${loadColorTheme() === "bright-blue"}"></button>`;
    }
    if (index === 16) {
      return `<button type="button" class="theme-swatch theme-swatch-dark-blue" data-color-theme="dark-blue" aria-label="Dark blue theme" aria-pressed="${loadColorTheme() === "dark-blue"}"></button>`;
    }
    if (index === 17) {
      return `<button type="button" class="theme-swatch theme-swatch-pastel-blue" data-color-theme="pastel-blue" aria-label="Pastel blue theme" aria-pressed="${loadColorTheme() === "pastel-blue"}"></button>`;
    }
    if (index === 18) {
      return `<button type="button" class="theme-swatch theme-swatch-bright-purple" data-color-theme="bright-purple" aria-label="Bright purple theme" aria-pressed="${loadColorTheme() === "bright-purple"}"></button>`;
    }
    if (index === 19) {
      return `<button type="button" class="theme-swatch theme-swatch-dark-purple" data-color-theme="dark-purple" aria-label="Dark purple theme" aria-pressed="${loadColorTheme() === "dark-purple"}"></button>`;
    }
    if (index === 20) {
      return `<button type="button" class="theme-swatch theme-swatch-pastel-purple" data-color-theme="pastel-purple" aria-label="Pastel purple theme" aria-pressed="${loadColorTheme() === "pastel-purple"}"></button>`;
    }
    return `<button type="button" class="theme-swatch" aria-label="Theme row ${row}, column ${column} unavailable" disabled></button>`;
  }).join("");

  const blankPage = document.querySelector(".blank-page");
  blankPage.classList.add("account-page");
  blankPage.innerHTML = `
    <button type="button" id="account-profile-image-button" class="account-profile-image-button" aria-label="Change profile picture">
      <img id="account-profile-image" class="account-profile-image" alt="Profile picture" />
    </button>
    <input id="account-profile-image-input" class="hidden" type="file" accept="image/*" aria-label="Choose a profile picture" />
    <button type="button" id="account-save-button" class="account-save-button">Save</button>
    <p id="account-save-status" class="account-sync-status" aria-live="polite"></p>
    <button type="button" id="account-theme-button" class="account-save-button">Theme</button>
    <div class="account-wipe-actions">
      <button type="button" id="wipe-all-items-button" class="account-wipe-button">Wipe all items</button>
      <button type="button" id="wipe-all-outfits-button" class="account-wipe-button">Wipe all outfits</button>
      <button type="button" id="wipe-all-info-button" class="account-wipe-button">Wipe all info</button>
    </div>
    <div id="theme-picker-modal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="theme-picker-title">
      <div class="modal-content theme-picker-content">
        <h2 id="theme-picker-title">Choose a theme</h2>
        <div class="theme-grid" role="group" aria-label="Color themes">${themeGrid}</div>
        <div class="modal-actions">
          <button type="button" id="close-theme-picker-button">Done</button>
        </div>
      </div>
    </div>
  `;

  const profileImageButton = document.getElementById("account-profile-image-button");
  const profileImageInput = document.getElementById("account-profile-image-input");
  const saveButton = document.getElementById("account-save-button");
  const saveStatus = document.getElementById("account-save-status");
  const profileImage = document.getElementById("account-profile-image");
  const accountThemeButton = document.getElementById("account-theme-button");
  const themePickerModal = document.getElementById("theme-picker-modal");
  const closeThemePickerButton = document.getElementById("close-theme-picker-button");

  setAccountProfileImage(profileImage);
  profileImageButton.addEventListener("click", () => profileImageInput.click());
  profileImageInput.addEventListener("change", async () => {
    const file = profileImageInput.files?.[0];
    if (!file) {
      return;
    }

    try {
      if (!file.type.startsWith("image/")) {
        throw new Error("Choose an image file.");
      }

      const imageData = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result !== "string" || !isDataUrl(reader.result)) {
            reject(new Error("The selected file could not be read as an image."));
            return;
          }
          resolve(reader.result);
        };
        reader.onerror = () => reject(reader.error || new Error("The selected image could not be read."));
        reader.readAsDataURL(file);
      });
      accountProfileImageId = await storeImageData(imageData);
      updateGoogleAuthUi();
      saveStatus.textContent = "Profile picture selected. Save to keep your changes.";
    } catch (error) {
      console.error("Could not update profile picture:", error);
      saveStatus.textContent = `Could not update profile picture: ${error.message || "Please try another image."}`;
    } finally {
      profileImageInput.value = "";
    }
  });

  saveButton.addEventListener("click", async () => {
    saveStatus.textContent = "Saving changes to your account…";
    await forceSaveToAccount();
    saveStatus.textContent = cloudSyncStatusMessage;
  });
  document.getElementById("wipe-all-items-button").addEventListener("click", () => openAccountWipeConfirmation("items"));
  document.getElementById("wipe-all-outfits-button").addEventListener("click", () => openAccountWipeConfirmation("outfits"));
  document.getElementById("wipe-all-info-button").addEventListener("click", () => openAccountWipeConfirmation("all"));

  accountThemeButton.addEventListener("click", () => {
    themePickerModal.classList.remove("hidden");
    themePickerModal.querySelector('.theme-swatch[aria-pressed="true"]').focus();
  });
  closeThemePickerButton.addEventListener("click", () => themePickerModal.classList.add("hidden"));
  themePickerModal.addEventListener("click", (event) => {
    if (event.target === themePickerModal) {
      themePickerModal.classList.add("hidden");
    }
  });
  const colorThemeSwatches = themePickerModal.querySelectorAll(".theme-swatch[data-color-theme]");
  const selectColorTheme = (selectedTheme) => {
    localStorage.setItem(COLOR_THEME_KEY, selectedTheme);
    applyColorTheme(selectedTheme);
    if (isFavoriteHeartColorLocked()) {
      saveFavoriteHeartColor(loadFavoriteHeartColor());
    }
    colorThemeSwatches.forEach((swatch) => {
      swatch.setAttribute("aria-pressed", String(swatch.dataset.colorTheme === selectedTheme));
    });
    themePickerModal.classList.add("hidden");
    accountThemeButton.focus();
  };
  colorThemeSwatches.forEach((swatch) => {
    swatch.addEventListener("click", () => selectColorTheme(swatch.dataset.colorTheme));
  });
}

function openAccountWipeConfirmation(wipeType) {
  const wipeOptions = {
    items: {
      title: "Wipe all items?",
      warning: "This deletes every item in your closet. Categories, outfits, and gallery photos will stay.",
      confirmLabel: "Wipe all items",
      successMessage: "All closet items were deleted.",
      run: wipeAllItems
    },
    outfits: {
      title: "Wipe all outfits?",
      warning: "This deletes the outfit board and all saved outfits. Your closet items and photos will stay.",
      confirmLabel: "Wipe all outfits",
      successMessage: "All outfits were deleted.",
      run: wipeAllOutfits
    },
    all: {
      title: "Wipe all info?",
      warning: "This deletes all closet items, outfits, and photos, including your custom profile picture. It also resets your favorite heart color and returns the app to its defaults. This cannot be undone.",
      confirmLabel: "Wipe all info",
      successMessage: "Everything was reset to the default starting point.",
      run: wipeAllInformation
    }
  };
  const option = wipeOptions[wipeType];
  if (!option) {
    return;
  }

  const modal = document.createElement("div");
  modal.className = "modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "account-wipe-title");
  modal.innerHTML = `
    <div class="modal-content">
      <h2 id="account-wipe-title"></h2>
      <p class="account-wipe-warning"></p>
      <div class="modal-actions">
        <button type="button" class="account-wipe-cancel">Cancel</button>
        <button type="button" class="account-wipe-confirm danger"></button>
      </div>
    </div>
  `;
  modal.querySelector("#account-wipe-title").textContent = option.title;
  modal.querySelector(".account-wipe-warning").textContent = option.warning;
  const cancelButton = modal.querySelector(".account-wipe-cancel");
  const confirmButton = modal.querySelector(".account-wipe-confirm");
  confirmButton.textContent = option.confirmLabel;
  const closeModal = () => modal.remove();
  cancelButton.addEventListener("click", closeModal);
  confirmButton.addEventListener("click", async () => {
    closeModal();
    const status = document.getElementById("account-save-status");
    if (status) {
      status.textContent = "Wiping data…";
    }
    try {
      await option.run();
      const currentStatus = document.getElementById("account-save-status");
      if (currentStatus) {
        currentStatus.textContent = option.successMessage;
      }
    } catch (error) {
      console.error(`Could not ${wipeType === "all" ? "wipe all information" : `wipe ${wipeType}`}:`, error);
      const currentStatus = document.getElementById("account-save-status");
      if (currentStatus) {
        currentStatus.textContent = `Could not finish wiping data: ${error.message || "Please try again."}`;
      }
    }
  });
  modal.addEventListener("click", (event) => {
    if (event.target === modal) {
      closeModal();
    }
  });
  document.body.appendChild(modal);
  confirmButton.focus();
}

async function saveAccountWipeState(expectedUserId = currentGoogleUser?.uid) {
  if (cloudSyncTimer) {
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
  }
  if ((currentGoogleUser?.uid || "") !== (expectedUserId || "")) {
    throw new Error("Your account changed before the changes could be saved.");
  }
  if (currentGoogleUser && firebaseDb) {
    await saveGoogleCloudState();
  }
}

async function wipeAllItems() {
  Object.keys(decks).forEach((deckName) => {
    decks[deckName] = [];
  });
  saveDecks();
  if (document.querySelector(".deck-grid")) {
    renderDecks();
  }
  await saveAccountWipeState();
}

async function wipeAllOutfits() {
  outfitBoardItems = [];
  favoriteOutfits = [];
  window.lastSpawnedOutfitRef = null;
  saveOutfitBoard();
  saveFavoriteOutfits();
  await saveAccountWipeState();
}

async function wipeAllInformation() {
  const userId = currentGoogleUser?.uid;
  if (cloudSyncTimer) {
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
  }
  try {
    await cloudSyncPromise;
  } catch (error) {
    console.error("A previous account save failed before wiping all information:", error);
  }
  if ((currentGoogleUser?.uid || "") !== (userId || "")) {
    throw new Error("Your account changed before all information could be wiped.");
  }

  await clearAllLocalImageData();
  if ((currentGoogleUser?.uid || "") !== (userId || "")) {
    throw new Error("Your account changed before all information could be wiped.");
  }
  localStorage.removeItem(FAVORITE_HEART_COLOR_LOCKED_KEY);
  resetClosetStateToDefault();
  closetViewMode = "list";
  localStorage.removeItem(CLOSET_VIEW_KEY);
  localStorage.removeItem(GALLERY_SORT_KEY);
  localStorage.removeItem(COLOR_THEME_KEY);
  applyColorTheme(DEFAULT_COLOR_THEME);
  window.lastSpawnedOutfitRef = null;
  updateGoogleAuthUi();
  await saveAccountWipeState(userId);

  if (userId && firebaseDb) {
    if (currentGoogleUser?.uid !== userId) {
      throw new Error("Your account changed before all account data could be deleted.");
    }
    await deleteAllCloudImages(userId);
  }
}

function showImagesPage() {
  currentPage = "gallery";
  const gallery = loadGallery();
  const pendingImageTarget = loadPendingImageTarget();
  const choosingForExistingItem = Boolean(
    pendingImageTarget &&
    decks[pendingImageTarget.deck] &&
    Number.isInteger(pendingImageTarget.index)
  );
  const gallerySortPreference = loadGallerySortPreference();
  const sortedGallery = sortGalleryImages(gallery, gallerySortPreference.mode, gallerySortPreference.direction);

  document.body.innerHTML = `
    <div class="top-buttons">
      <button type="button" id="menu-button" class="page-switch menu-button" aria-label="Open menu">☰</button>
      <button type="button" id="page-back-button" class="page-switch" aria-label="Back">←</button>
    </div>
    <div id="sidebar-backdrop" class="sidebar-backdrop hidden"></div>
    <aside id="sidebar" class="sidebar hidden" aria-hidden="true">
      <button type="button" id="sidebar-close" class="sidebar-close" aria-label="Close menu">×</button>
      <nav class="sidebar-nav" aria-label="Page options">
        <button type="button" id="menu-closet" class="sidebar-item">The Closet</button>
        <button type="button" id="menu-favorites" class="sidebar-item">Favorites</button>
        <button type="button" id="menu-outfits" class="sidebar-item">Outfits</button>
        <button type="button" id="menu-outfit" class="sidebar-item">Outfit Maker</button>
      </nav>
    </aside>
    <div class="gallery-page">
      <h2>${choosingForExistingItem ? "Choose image" : "The Image Gallery"}</h2>
      ${choosingForExistingItem ? "" : `
        <form id="gallery-form">
          <input id="gallery-url" type="text" placeholder="Paste image URL" />
          <button type="submit">Add image</button>
        </form>
        <div class="gallery-sort-controls">
          <label for="gallery-sort-mode">Sort by</label>
          <select id="gallery-sort-mode">
            <option value="addedAt" ${gallerySortPreference.mode === "addedAt" ? "selected" : ""}>Newest added</option>
            <option value="lastEditedAt" ${gallerySortPreference.mode === "lastEditedAt" ? "selected" : ""}>Latest edited</option>
            <option value="usageCount" ${gallerySortPreference.mode === "usageCount" ? "selected" : ""}>Times used</option>
          </select>
          <button type="button" id="gallery-sort-direction" class="gallery-sort-toggle" aria-label="Toggle sort direction">
            ${
              gallerySortPreference.mode === "usageCount"
                ? (gallerySortPreference.direction === "desc" ? "Most" : "Least")
                : gallerySortPreference.mode === "lastEditedAt"
                  ? (gallerySortPreference.direction === "desc" ? "Latest" : "Oldest")
                  : (gallerySortPreference.direction === "desc" ? "Newest" : "Oldest")
            }
          </button>
        </div>
        <div style="text-align: center; margin: 1rem 0;">
          <label for="gallery-file-input" style="display: block; margin-bottom: 0.5rem;">Or upload from device:</label>
          <input type="file" id="gallery-file-input" accept="image/*" multiple style="display: block; margin: 0 auto;" />
        </div>
      `}
      <div class="gallery-list">
        ${sortedGallery.length ? sortedGallery.map((image, index) => {
          const src = typeof image === "string" ? image : image?.src || "";
          const imageId = typeof image === "object" && image ? image.imageId : "";
          return `
          <div class="gallery-item">
            <img src="${escapeHtmlAttribute(src)}" data-image-id="${escapeHtmlAttribute(imageId)}" alt="gallery item" />
            <div class="gallery-item-actions">
              <button class="gallery-use" data-gallery-index="${index}">${choosingForExistingItem ? "Choose" : "Use image"}</button>
              ${choosingForExistingItem ? "" : `<button type="button" class="gallery-delete" data-gallery-index="${index}" aria-label="Delete image">×</button>`}
            </div>
          </div>
        `;
        }).join("") : "<p>No images yet.</p>"}
      </div>
    </div>
  `;

  addAuthControls();
  document.querySelectorAll(".gallery-item img[data-image-id]").forEach((image) => {
    const imageId = image.dataset.imageId;
    if (imageId) hydrateStoredImage(image, { imageId });
  });

  document.querySelectorAll(".gallery-item img").forEach((image) => {
    image.addEventListener("click", () => {
      const galleryIndex = Number(image.closest(".gallery-item")?.querySelector(".gallery-use")?.dataset.galleryIndex);
      const galleryImage = sortedGallery[galleryIndex];
      if (galleryImage) {
        openImageEditModal(galleryImage);
      }
    });
  });

  const menuButton = document.getElementById("menu-button");
  const pageBackButton = document.getElementById("page-back-button");
  const sidebar = document.getElementById("sidebar");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const sidebarClose = document.getElementById("sidebar-close");
  const menuCloset = document.getElementById("menu-closet");
  const menuFavorites = document.getElementById("menu-favorites");
  const menuOutfits = document.getElementById("menu-outfits");
  const menuOutfit = document.getElementById("menu-outfit");

  const openSidebar = () => {
    sidebar.classList.remove("hidden");
    sidebarBackdrop.classList.remove("hidden");
    sidebar.setAttribute("aria-hidden", "false");
  };

  const closeSidebar = () => {
    sidebar.classList.add("hidden");
    sidebarBackdrop.classList.add("hidden");
    sidebar.setAttribute("aria-hidden", "true");
  };

  if (menuButton) {
    menuButton.addEventListener("click", openSidebar);
  }

  if (sidebarClose) {
    sidebarClose.addEventListener("click", closeSidebar);
  }

  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener("click", closeSidebar);
  }

  if (menuCloset) {
    menuCloset.addEventListener("click", () => {
      if (choosingForExistingItem) {
        clearPendingImageTarget();
      }
      showMainPage();
    });
  }

  if (menuFavorites) {
    menuFavorites.addEventListener("click", () => {
      closeSidebar();
      showFavoritesPage();
    });
  }

  if (menuOutfits) {
    menuOutfits.addEventListener("click", () => {
      closeSidebar();
      showOutfitsPage();
    });
  }

  if (menuOutfit) {
    menuOutfit.addEventListener("click", () => {
      closeSidebar();
      showOutfitMaker();
    });
  }

  if (pageBackButton) {
    pageBackButton.addEventListener("click", () => {
      if (choosingForExistingItem) {
        clearPendingImageTarget();
      }
      showMainPage();
    });
  }

  const galleryForm = document.getElementById("gallery-form");
  if (galleryForm) {
    galleryForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = document.getElementById("gallery-url");
      const value = input.value.trim();
      if (!value) {
        return;
      }

      saveGallery([value]);
      showImagesPage();
    });
  }

  const gallerySortMode = document.getElementById("gallery-sort-mode");
  const gallerySortDirection = document.getElementById("gallery-sort-direction");

  if (gallerySortMode) {
    gallerySortMode.addEventListener("change", () => {
      const sortPreference = loadGallerySortPreference();
      saveGallerySortPreference(gallerySortMode.value, sortPreference.direction);
      showImagesPage();
    });
  }

  if (gallerySortDirection) {
    gallerySortDirection.addEventListener("click", () => {
      const sortPreference = loadGallerySortPreference();
      const nextDirection = sortPreference.direction === "desc" ? "asc" : "desc";
      saveGallerySortPreference(sortPreference.mode, nextDirection);
      showImagesPage();
    });
  }

  const fileInput = document.getElementById("gallery-file-input");
  if (fileInput) {
    fileInput.addEventListener("change", (event) => {
      const files = Array.from(event.target.files);
      if (files.length === 0) return;

      const dataUrls = [];
      let loaded = 0;

      files.forEach((file) => {
        const reader = new FileReader();
        reader.onload = async (e) => {
          dataUrls.push(e.target.result);
          loaded++;
          if (loaded === files.length) {
            try {
              const storedImages = await Promise.all(dataUrls.map(async (dataUrl) => ({ imageId: await storeImageData(dataUrl) })));
              if (saveGallery(storedImages)) {
                showImagesPage();
              }
            } catch (error) {
              console.error("Could not store uploaded images:", error);
              alert("The photos could not be saved. Please try again with fewer or smaller images.");
            }
          }
        };
        reader.readAsDataURL(file);
      });
    });
  }

  document.querySelectorAll(".gallery-use").forEach((button) => {
    button.addEventListener("click", () => {
      const galleryIndex = Number(button.dataset.galleryIndex);
      const galleryImage = sortedGallery[galleryIndex];
      if (!galleryImage) return;
      touchGalleryImage(galleryImage, 1);
      const imageItem = typeof galleryImage === "string"
        ? { src: galleryImage, name: "", favorite: false }
        : { imageId: galleryImage.imageId, name: "", favorite: false };

      if (choosingForExistingItem) {
        const deck = decks[pendingImageTarget.deck];
        const index = pendingImageTarget.index;
        if (!deck || index < 0 || index >= deck.length) {
          clearPendingImageTarget();
          showMainPage();
          return;
        }

        const originalItem = deck[index];
        const replacementImage = typeof galleryImage === "string"
          ? { src: galleryImage }
          : { imageId: galleryImage.imageId };

        if (pendingImageTarget.slot === "primary" && isImageEntry(originalItem)) {
          const { src, imageId, ...itemDetails } = originalItem;
          deck[index] = { ...itemDetails, ...replacementImage };
        } else if (pendingImageTarget.slot === "primary" && (isImageUrl(originalItem) || isDataUrl(originalItem))) {
          deck[index] = { ...replacementImage, name: "", favorite: false };
        } else if (pendingImageTarget.slot === "secondary" && isImageEntry(originalItem)) {
          deck[index] = { ...originalItem, secondImage: replacementImage };
        } else if (isImageEntry(originalItem) || isImageUrl(originalItem) || isDataUrl(originalItem)) {
          const primaryImage = isImageEntry(originalItem)
            ? originalItem
            : { src: originalItem, name: "", favorite: false };
          if (primaryImage.secondImage) {
            alert("Each item can have up to two images.");
            return;
          }
          deck[index] = { ...primaryImage, secondImage: imageItem };
        } else {
          imageItem.name = getItemLabel(originalItem);
          imageItem.favorite = isItemFavorite(originalItem);
          deck[index] = imageItem;
        }
        if (!saveDecks()) {
          deck[index] = originalItem;
          alert("The image could not be saved. Please try again.");
          return;
        }

        clearPendingImageTarget();
        showMainPage();
        renderDecks();
        return;
      }
      
      // Show modal to choose category and name
      const categoryOptions = deckNames.map(name => `<option value="${name}">${name.charAt(0).toUpperCase() + name.slice(1)}</option>`).join("");
      
      const modalHtml = `
        <div id="image-add-modal" class="modal" style="display: flex;">
          <div class="modal-content">
            <h3>Add Image to Category</h3>
            <div style="margin: 1rem 0;">
              <label for="image-category-select">Category:</label>
              <select id="image-category-select" style="width: 100%; padding: 0.5rem; margin-top: 0.25rem;">
                ${categoryOptions}
              </select>
            </div>
            <div style="margin: 1rem 0;">
              <label for="image-name-input">Item Name (optional):</label>
              <input type="text" id="image-name-input" placeholder="e.g. Red shirt" style="width: 100%; padding: 0.5rem; margin-top: 0.25rem; box-sizing: border-box;" />
            </div>
            <p id="image-add-error" class="form-error hidden" role="alert"></p>
            <div class="modal-actions">
              <button type="button" id="image-add-confirm">Add</button>
              <button type="button" id="image-add-cancel">Cancel</button>
            </div>
          </div>
        </div>
      `;
      
      document.body.insertAdjacentHTML("beforeend", modalHtml);
      
      const modal = document.getElementById("image-add-modal");
      const categorySelect = document.getElementById("image-category-select");
      const nameInput = document.getElementById("image-name-input");
      const confirmBtn = document.getElementById("image-add-confirm");
      const cancelBtn = document.getElementById("image-add-cancel");
      
      const closeModal = () => {
        modal.remove();
      };
      
      confirmBtn.addEventListener("click", () => {
        const selectedDeck = categorySelect.value;
        const itemName = nameInput.value.trim();
        const errorMessage = document.getElementById("image-add-error");

        // If there is a pending image target (user clicked + on a specific item), replace that item
        const pendingTarget = loadPendingImageTarget();

        imageItem.name = itemName;

        let undoChange;
        let usedPendingTarget = false;
        if (pendingTarget && pendingTarget.deck && Number.isInteger(pendingTarget.index) && decks[pendingTarget.deck]) {
          // Ensure index is within bounds
          const idx = Math.max(0, Math.min(pendingTarget.index, decks[pendingTarget.deck].length - 1));
          const previousItem = decks[pendingTarget.deck][idx];
          decks[pendingTarget.deck][idx] = imageItem;
          undoChange = () => {
            decks[pendingTarget.deck][idx] = previousItem;
          };
          usedPendingTarget = true;
        } else if (selectedDeck && decks[selectedDeck]) {
          decks[selectedDeck].push(imageItem);
          undoChange = () => {
            decks[selectedDeck].pop();
          };
        }

        if (!saveDecks()) {
          undoChange?.();
          if (errorMessage) {
            errorMessage.textContent = "This photo is too large to save here. Try a smaller image, or remove some gallery photos first.";
            errorMessage.classList.remove("hidden");
          }
          return;
        }

        if (usedPendingTarget) {
          clearPendingImageTarget();
        }
        closeModal();
        // Return to the main page so the user sees the newly added item immediately
        showMainPage();
        renderDecks();
      });
      
      cancelBtn.addEventListener("click", closeModal);
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
      });
    });
  });

  document.querySelectorAll(".gallery-delete").forEach((button) => {
    button.addEventListener("click", () => deleteGalleryImage(Number(button.dataset.galleryIndex)));
  });
}

function showOutfitsPage() {
  currentPage = "outfits";
  const outfitsHtml = favoriteOutfits.length ? `
    <section class="deck favorite-outfits-deck">
      <div class="deck-header"><h2>Your Outfits (${favoriteOutfits.length})</h2></div>
      <div class="favorite-outfit-list">
        ${favoriteOutfits.map((outfit, index) => {
          const missingCount = getOutfitAvailability(outfit).missingCount;
          const missingMessage = getOutfitMissingMessage(missingCount);
          return `
            <div class="saved-outfit-entry${missingCount ? " has-missing-items" : ""}">
              <button type="button" class="outfit-favorite-toggle ${outfit.favorite ? "filled" : ""}" data-outfit-index="${index}" aria-label="${outfit.favorite ? "Unfavorite outfit" : "Favorite outfit"}">${isIos() ? heartSvg() : (outfit.favorite ? "❤" : "♡")}</button>
              ${missingCount ? `<span class="missing-outfit-indicator" role="img" aria-label="${missingMessage}" title="${missingMessage}"></span>` : ""}
              <button type="button" class="favorite-outfit-card" data-outfit-index="${index}" aria-label="View outfit ${index + 1}">
                <span class="favorite-outfit-collage" data-outfit-images="${index}"></span>
                <span class="favorite-outfit-name">${escapeHtmlAttribute(outfit.name || `Outfit ${index + 1}`)}</span>
              </button>
            </div>
          `;
        }).join("")}
      </div>
    </section>` : `
    <section class="deck favorite-outfits-deck">
      <div class="deck-header"><h2>Your Outfits (0)</h2></div>
      <p class="empty-message">No saved outfits yet. Create one in the outfit maker.</p>
    </section>`;

  document.body.innerHTML = `
    <div class="top-buttons">
      <button type="button" id="menu-button" class="page-switch menu-button" aria-label="Open menu">☰</button>
      <button type="button" id="outfits-back-button" class="page-switch" aria-label="Back">←</button>
    </div>
    <div id="sidebar-backdrop" class="sidebar-backdrop hidden"></div>
    <aside id="sidebar" class="sidebar hidden" aria-hidden="true">
      <button type="button" id="sidebar-close" class="sidebar-close" aria-label="Close menu">×</button>
      <nav class="sidebar-nav" aria-label="Page options">
        <button type="button" id="menu-closet" class="sidebar-item">The Closet</button>
        <button type="button" id="menu-favorites" class="sidebar-item">Favorites</button>
        <button type="button" id="menu-outfits" class="sidebar-item">Outfits</button>
        <button type="button" id="menu-gallery" class="sidebar-item">The Image Gallery</button>
        <button type="button" id="menu-outfit" class="sidebar-item">Outfit Maker</button>
      </nav>
    </aside>
    <main class="outfits-page">
      <div class="favorites-title-row">
        <h2>Outfits</h2>
      </div>
      ${outfitsHtml}
    </main>
  `;

  addAuthControls();
  document.querySelectorAll(".favorite-outfit-collage").forEach((collage) => {
    const outfit = favoriteOutfits[Number(collage.dataset.outfitImages)];
    (outfit?.items || []).slice(0, 4).forEach((item) => {
      const image = document.createElement("img");
      image.alt = item.name || "outfit item";
      hydrateStoredImage(image, getOutfitSource(item));
      collage.appendChild(image);
    });
  });

  document.querySelectorAll(".favorite-outfit-card").forEach((card) => {
    card.addEventListener("click", () => openFavoriteOutfitDetails(Number(card.dataset.outfitIndex)));
  });

  document.querySelectorAll(".outfit-favorite-toggle").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleOutfitFavorite(Number(button.dataset.outfitIndex), button);
    });
  });

  const menuButton = document.getElementById("menu-button");
  const outfitsBackButton = document.getElementById("outfits-back-button");
  const sidebar = document.getElementById("sidebar");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const sidebarClose = document.getElementById("sidebar-close");
  const menuCloset = document.getElementById("menu-closet");
  const menuFavorites = document.getElementById("menu-favorites");
  const menuOutfits = document.getElementById("menu-outfits");
  const menuGallery = document.getElementById("menu-gallery");
  const menuOutfit = document.getElementById("menu-outfit");

  const openSidebar = () => {
    sidebar.classList.remove("hidden");
    sidebarBackdrop.classList.remove("hidden");
    sidebar.setAttribute("aria-hidden", "false");
  };

  const closeSidebar = () => {
    sidebar.classList.add("hidden");
    sidebarBackdrop.classList.add("hidden");
    sidebar.setAttribute("aria-hidden", "true");
  };

  if (menuButton) menuButton.addEventListener("click", openSidebar);
  if (sidebarClose) sidebarClose.addEventListener("click", closeSidebar);
  if (sidebarBackdrop) sidebarBackdrop.addEventListener("click", closeSidebar);
  if (menuCloset) menuCloset.addEventListener("click", showMainPage);
  if (menuFavorites) menuFavorites.addEventListener("click", showFavoritesPage);
  if (menuGallery) menuGallery.addEventListener("click", showImagesPage);
  if (menuOutfit) menuOutfit.addEventListener("click", showOutfitMaker);
  if (outfitsBackButton) outfitsBackButton.addEventListener("click", showMainPage);
}

function showFavoritesPage() {
  currentPage = "favorites";
  const favoriteHeartColorLocked = isFavoriteHeartColorLocked();
  applyFavoriteHeartColor();
  const searchQuery = favoritesSearchQuery.trim();
  let visibleFavoriteCount = 0;
  const categoriesHtml = deckNames.map((deckName) => {
    const collapsed = Boolean(collapsedDecks[deckName]);
    const title = deckName.charAt(0).toUpperCase() + deckName.slice(1);
    const favorites = decks[deckName]
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => isItemFavorite(item));
    const matchingFavorites = favorites.filter(({ item }) =>
      (!searchQuery || itemMatchesSearch(item, searchQuery, favoritesSearchType)) && itemMatchesTags(item, favoritesTagFilters)
    );
    const hasFavorites = matchingFavorites.length > 0;
    visibleFavoriteCount += matchingFavorites.length;
    if ((searchQuery || favoritesTagFilters.size) && !hasFavorites) {
      return "";
    }
    const listItems = hasFavorites && !collapsed
      ? matchingFavorites.map(({ item, index }) => {
          const label = getItemLabel(item) || "Unnamed item";
          const imageHtml = isImageEntry(item)
            ? item.imageId
              ? `<img data-image-id="${escapeHtmlAttribute(item.imageId)}" alt="${escapeHtmlAttribute(label)}" />`
              : `<img src="${escapeHtmlAttribute(item.src)}" alt="${escapeHtmlAttribute(label)}" />`
            : "";
          return `
            <li>
              <div class="content">
                ${imageHtml}
                <button type="button" class="favorite-item-details" data-deck="${deckName}" data-index="${index}">${escapeHtmlAttribute(label)}</button>
              </div>
              <button type="button" class="favorite-toggle filled" data-deck="${deckName}" data-index="${index}" aria-label="Unfavorite item">❤</button>
            </li>`;
        }).join("")
      : "";

    return `
      <section class="deck${collapsed ? " collapsed" : ""}" data-deck="${deckName}">
        <div class="deck-header">
          <h2>${title}</h2>
          <div class="header-actions">
            <button type="button" class="collapse-toggle" data-deck="${deckName}" aria-label="${collapsed ? "Expand category" : "Collapse category"}">${collapsed ? "▲" : "▼"}</button>
          </div>
        </div>
        <div class="collapsed-note"></div>
        <ul class="favorites-list">
          ${collapsed ? "" : hasFavorites ? listItems : "<li class=\"empty-message\">No favorites in this category.</li>"}
        </ul>
      </section>`;
  }).join("");
  const favoritedOutfits = favoriteOutfits.filter((outfit) => outfit.favorite);
  const favoriteOutfitsHtml = favoritedOutfits.length ? `
    <section class="deck favorite-outfits-deck">
      <div class="deck-header"><h2>Your Favorite Outfits (${favoritedOutfits.length})</h2></div>
      <div class="favorite-outfit-list">
        ${favoritedOutfits.map((outfit, index) => {
          const outfitIndex = favoriteOutfits.indexOf(outfit);
          const missingCount = getOutfitAvailability(outfit).missingCount;
          const missingMessage = getOutfitMissingMessage(missingCount);
          return `
            <div class="saved-outfit-entry${missingCount ? " has-missing-items" : ""}">
              <button type="button" class="outfit-favorite-toggle ${outfit.favorite ? "filled" : ""}" data-outfit-index="${outfitIndex}" aria-label="${outfit.favorite ? "Unfavorite outfit" : "Favorite outfit"}">${isIos() ? heartSvg() : (outfit.favorite ? "❤" : "♡")}</button>
              ${missingCount ? `<span class="missing-outfit-indicator" role="img" aria-label="${missingMessage}" title="${missingMessage}"></span>` : ""}
              <button type="button" class="favorite-outfit-card" data-outfit-index="${outfitIndex}" aria-label="View favorite outfit ${index + 1}">
                <span class="favorite-outfit-collage" data-outfit-images="${outfitIndex}"></span>
                <span class="favorite-outfit-name">${escapeHtmlAttribute(outfit.name || `Outfit ${outfitIndex + 1}`)}</span>
              </button>
            </div>`;
        }).join("")}
      </div>
    </section>` : "";

  document.body.innerHTML = `
    <div class="top-buttons">
      <button type="button" id="menu-button" class="page-switch menu-button" aria-label="Open menu">☰</button>
      <button type="button" id="favorites-back-button" class="page-switch" aria-label="Back">←</button>
      <button type="button" id="favorites-view-toggle-button" class="page-switch view-toggle-button" aria-label="Switch to gallery view">Gallery</button>
    </div>
    <div id="sidebar-backdrop" class="sidebar-backdrop hidden"></div>
    <aside id="sidebar" class="sidebar hidden" aria-hidden="true">
      <button type="button" id="sidebar-close" class="sidebar-close" aria-label="Close menu">×</button>
      <nav class="sidebar-nav" aria-label="Page options">
        <button type="button" id="menu-closet" class="sidebar-item">The Closet</button>
        <button type="button" id="menu-favorites" class="sidebar-item">Favorites</button>
        <button type="button" id="menu-outfits" class="sidebar-item">Outfits</button>
        <button type="button" id="menu-gallery" class="sidebar-item">The Image Gallery</button>
        <button type="button" id="menu-outfit" class="sidebar-item">Outfit Maker</button>
      </nav>
    </aside>
    <main class="favorites-page${closetViewMode === "gallery" ? " gallery-view" : closetViewMode === "condensed" ? " condensed-view" : " list-view"}">
      <div class="favorites-title-row">
        <h2>Favorites</h2>
        <button type="button" id="heart-color-button" class="heart-color-button" aria-label="Choose favorite heart color">♥ ♥ ♥</button>
      </div>
      <div class="search-box">
        <label class="sr-only" for="favorites-search">Search favorite items</label>
        <input id="favorites-search" type="search" placeholder="Search your favorites" autocomplete="off" />
        <label class="search-type-label" for="favorites-search-type">Match</label>
        <select id="favorites-search-type" aria-label="Search type">
          <option value="contains">Contains</option>
          <option value="starts-with">Starts with</option>
        </select>
        <button type="button" id="favorites-tag-filter-button" class="search-tag-filter-button">Filter</button>
        <div id="favorites-tag-filter-panel" class="search-tag-filter-panel hidden"></div>
      </div>
      <p id="favorites-search-empty" class="search-empty${searchQuery && visibleFavoriteCount === 0 ? "" : " hidden"}">No favorite items match that search.</p>
      ${categoriesHtml}
      ${favoriteOutfitsHtml}
    </main>
    <div id="heart-color-modal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="heart-color-title">
      <div class="modal-content">
        <h2 id="heart-color-title">Heart color</h2>
        <label class="color-picker-label" for="heart-color-input">Choose a color</label>
        <input id="heart-color-input" type="color" value="${escapeHtmlAttribute(loadFavoriteHeartColor())}" />
        <div class="modal-actions heart-color-modal-actions">
          <button type="button" id="attach-heart-color-theme-button">Attach to theme</button>
          <button type="button" id="favorite-heart-color-lock-button" class="heart-color-lock-button" aria-label="${favoriteHeartColorLocked ? "Unlock favorite hearts from the theme" : "Lock favorite hearts to the theme"}" aria-pressed="${favoriteHeartColorLocked}">${favoriteHeartColorLocked ? "🔒" : "🔓"}</button>
          <button type="button" id="close-heart-color-button">Done</button>
        </div>
      </div>
    </div>
  `;

  addAuthControls();
  document.querySelectorAll(".favorites-page img[data-image-id]").forEach((image) => {
    const imageId = image.dataset.imageId;
    if (imageId) hydrateStoredImage(image, { imageId });
  });

  document.querySelectorAll(".favorite-item-details").forEach((button) => {
    button.addEventListener("click", () => openItemDetails(button.dataset.deck, Number(button.dataset.index), { favoriteOnly: true }));
  });

  document.querySelectorAll(".favorite-outfit-collage").forEach((collage) => {
    const outfit = favoriteOutfits[Number(collage.dataset.outfitImages)];
    (outfit?.items || []).slice(0, 4).forEach((item) => {
      const image = document.createElement("img");
      image.alt = item.name || "outfit item";
      hydrateStoredImage(image, getOutfitSource(item));
      collage.appendChild(image);
    });
  });

  document.querySelectorAll(".favorite-outfit-card").forEach((card) => {
    card.addEventListener("click", () => openFavoriteOutfitDetails(Number(card.dataset.outfitIndex)));
  });

  document.querySelectorAll(".outfit-favorite-toggle").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleOutfitFavorite(Number(button.dataset.outfitIndex), button);
    });
  });

  const menuButton = document.getElementById("menu-button");
  const favoritesBackButton = document.getElementById("favorites-back-button");
  const sidebar = document.getElementById("sidebar");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const sidebarClose = document.getElementById("sidebar-close");
  const menuCloset = document.getElementById("menu-closet");
  const menuOutfits = document.getElementById("menu-outfits");
  const menuGallery = document.getElementById("menu-gallery");
  const menuOutfit = document.getElementById("menu-outfit");
  const favoritesSearch = document.getElementById("favorites-search");
  const favoritesSearchTypeInput = document.getElementById("favorites-search-type");
  const favoritesTagFilterButton = document.getElementById("favorites-tag-filter-button");
  const favoritesViewToggleButton = document.getElementById("favorites-view-toggle-button");
  const heartColorButton = document.getElementById("heart-color-button");
  const heartColorModal = document.getElementById("heart-color-modal");
  const heartColorInput = document.getElementById("heart-color-input");
  const attachHeartColorToThemeButton = document.getElementById("attach-heart-color-theme-button");
  const heartColorLockButton = document.getElementById("favorite-heart-color-lock-button");
  const closeHeartColorButton = document.getElementById("close-heart-color-button");
  const updateHeartColorLockButton = () => {
    const locked = isFavoriteHeartColorLocked();
    heartColorLockButton.textContent = locked ? "🔒" : "🔓";
    heartColorLockButton.setAttribute("aria-label", locked ? "Unlock favorite hearts from the theme" : "Lock favorite hearts to the theme");
    heartColorLockButton.setAttribute("aria-pressed", String(locked));
    heartColorInput.disabled = locked;
  };

  updateHeartColorLockButton();

  if (favoritesSearch) {
    favoritesSearch.value = favoritesSearchQuery;
    favoritesSearch.addEventListener("input", () => {
      favoritesSearchQuery = favoritesSearch.value;
      showFavoritesPage();
      document.getElementById("favorites-search")?.focus();
    });
  }

  if (favoritesSearchTypeInput) {
    favoritesSearchTypeInput.value = favoritesSearchType;
    favoritesSearchTypeInput.addEventListener("change", () => {
      favoritesSearchType = favoritesSearchTypeInput.value;
      showFavoritesPage();
    });
  }

  if (favoritesTagFilterButton) {
    bindTagFilter("favorites-tag-filter-button", "favorites-tag-filter-panel", favoritesTagFilters, showFavoritesPage);
  }

  if (favoritesViewToggleButton) {
    favoritesViewToggleButton.textContent = getViewToggleLabel();
    favoritesViewToggleButton.setAttribute("aria-label", `${getViewModeName()}. Change view`);
    favoritesViewToggleButton.addEventListener("click", () => {
      closetViewMode = getNextViewMode();
      saveClosetViewMode();
      showFavoritesPage();
    });
  }

  if (heartColorButton && heartColorModal) {
    heartColorButton.addEventListener("click", () => heartColorModal.classList.remove("hidden"));
  }

  if (heartColorInput) {
    heartColorInput.addEventListener("input", () => {
      if (isFavoriteHeartColorLocked()) {
        return;
      }
      saveFavoriteHeartColor(heartColorInput.value);
      applyFavoriteHeartColor(heartColorInput.value);
    });
  }

  if (attachHeartColorToThemeButton && heartColorInput) {
    attachHeartColorToThemeButton.addEventListener("click", () => {
      const themeFavoriteColor = getComputedStyle(document.documentElement)
        .getPropertyValue("--theme-favorite-color")
        .trim();
      if (!/^#[0-9a-f]{6}$/i.test(themeFavoriteColor)) {
        alert("The current theme does not provide a valid matching heart color.");
        return;
      }

      heartColorInput.value = themeFavoriteColor;
      saveFavoriteHeartColor(themeFavoriteColor);
      applyFavoriteHeartColor(themeFavoriteColor);
    });
  }

  if (heartColorLockButton && heartColorInput) {
    heartColorLockButton.addEventListener("click", () => {
      const locked = !isFavoriteHeartColorLocked();
      if (locked) {
        const themeFavoriteColor = getThemeFavoriteHeartColor();
        if (!/^#[0-9a-f]{6}$/i.test(themeFavoriteColor)) {
          alert("The current theme does not provide a valid matching heart color.");
          return;
        }
        saveFavoriteHeartColorLocked(true);
        heartColorInput.value = themeFavoriteColor;
        saveFavoriteHeartColor(themeFavoriteColor);
        applyFavoriteHeartColor(themeFavoriteColor);
      } else {
        saveFavoriteHeartColorLocked(false);
      }
      updateHeartColorLockButton();
    });
  }

  if (closeHeartColorButton && heartColorModal) {
    closeHeartColorButton.addEventListener("click", () => heartColorModal.classList.add("hidden"));
  }

  if (heartColorModal) {
    heartColorModal.addEventListener("click", (event) => {
      if (event.target === heartColorModal) heartColorModal.classList.add("hidden");
    });
  }

  const openSidebar = () => {
    sidebar.classList.remove("hidden");
    sidebarBackdrop.classList.remove("hidden");
    sidebar.setAttribute("aria-hidden", "false");
  };

  const closeSidebar = () => {
    sidebar.classList.add("hidden");
    sidebarBackdrop.classList.add("hidden");
    sidebar.setAttribute("aria-hidden", "true");
  };

  if (menuButton) {
    menuButton.addEventListener("click", openSidebar);
  }

  if (sidebarClose) {
    sidebarClose.addEventListener("click", closeSidebar);
  }

  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener("click", closeSidebar);
  }

  if (menuCloset) {
    menuCloset.addEventListener("click", () => {
      clearFavoritesSearch();
      showMainPage();
    });
  }

  if (menuOutfits) {
    menuOutfits.addEventListener("click", () => {
      clearFavoritesSearch();
      closeSidebar();
      showOutfitsPage();
    });
  }

  if (menuGallery) {
    menuGallery.addEventListener("click", () => {
      clearFavoritesSearch();
      closeSidebar();
      showImagesPage();
    });
  }

  if (menuOutfit) {
    menuOutfit.addEventListener("click", () => {
      clearFavoritesSearch();
      closeSidebar();
      showOutfitMaker();
    });
  }

  if (favoritesBackButton) {
    favoritesBackButton.addEventListener("click", () => {
      clearFavoritesSearch();
      showMainPage();
    });
  }

  document.querySelectorAll(".collapse-toggle").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const deckName = button.dataset.deck;
      collapsedDecks[deckName] = !collapsedDecks[deckName];
      saveDecks();
      showFavoritesPage();
    });
  });
}

document.querySelectorAll(".deck").forEach((section) => {
  section.addEventListener("dragstart", handleDeckDragStart);
  section.addEventListener("dragover", handleDeckDragOver);
  section.addEventListener("dragleave", handleDeckDragLeave);
  section.addEventListener("drop", handleDeckDrop);
  section.addEventListener("dragend", handleDeckDragEnd);
});

function openSidebar() {
  const sidebarEl = document.getElementById("sidebar");
  const backdropEl = document.getElementById("sidebar-backdrop");
  if (!sidebarEl || !backdropEl) return;
  sidebarEl.classList.remove("hidden");
  backdropEl.classList.remove("hidden");
  sidebarEl.setAttribute("aria-hidden", "false");
}

function closeSidebar() {
  const sidebarEl = document.getElementById("sidebar");
  const backdropEl = document.getElementById("sidebar-backdrop");
  if (!sidebarEl || !backdropEl) return;
  sidebarEl.classList.add("hidden");
  backdropEl.classList.add("hidden");
  sidebarEl.setAttribute("aria-hidden", "true");
}

async function initializeApp() {
  applyColorTheme();
  applyFavoriteHeartColor();
  try {
    await moveExistingPhotosToImageStorage();
  } catch (error) {
    console.error("Could not prepare image storage:", error);
  }
  showMainPage();
  renderDecks();
}

initializeApp();
