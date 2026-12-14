(() => {
  "use strict";

  const PROFILE_KEY = "oygarden-resource-profile";
  const pathname = window.location.pathname;

  function getProfile() {
    try {
      return JSON.parse(window.localStorage.getItem(PROFILE_KEY));
    } catch {
      return null;
    }
  }

  function saveProfile(profile) {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  }

  function getOrCreateDeviceId() {
    let profile = getProfile();
    if (profile?.deviceId) {
      return profile.deviceId;
    }

    const deviceId = window.crypto?.randomUUID
      ? window.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    profile = profile || {};
    profile.deviceId = deviceId;
    saveProfile(profile);
    return deviceId;
  }

  async function api(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "The request failed.");
    }
    return data;
  }

  function formatDate(value) {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  }

  function resourceUrl(resource) {
    return resource.type === "camera"
      ? `/camera/${resource.slug}`
      : `/resource/${resource.slug}`;
  }

  function showToast(message) {
    const toast = document.querySelector("#toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("visible");
    window.setTimeout(() => toast.classList.remove("visible"), 2800);
  }

  async function renderOverview() {
    const list = document.querySelector("#resource-list");
    if (!list) return;

    try {
      const { resources } = await api("/api/resources");
      document.querySelector("#resource-count").textContent =
        `${resources.length} ${resources.length === 1 ? "resource" : "resources"}`;

      if (!resources.length) {
        list.innerHTML = "<p>No resources have been added yet.</p>";
        return;
      }

      list.replaceChildren(...resources.map((resource) => {
        const card = document.createElement("a");
        card.className = "resource-card";
        card.href = resourceUrl(resource);

        const type = document.createElement("span");
        type.className = "eyebrow";
        type.textContent = resource.type === "camera" ? "Camera" : "Shared resource";

        const title = document.createElement("h2");
        title.textContent = resource.name;

        const status = document.createElement("div");
        status.className = "status-label";
        const dot = document.createElement("span");
        dot.className = `status-dot${resource.currentHolder ? " in-use" : ""}`;
        const label = document.createElement("span");
        label.textContent = resource.currentHolder ? "In possession" : "Available";
        status.append(dot, label);

        const holder = document.createElement("p");
        holder.className = "holder";
        holder.textContent = resource.currentHolder
          ? `${resource.currentHolder.name} · ${resource.currentHolder.phone}`
          : "Ready for checkout";

        card.append(type, title, status, holder);
        return card;
      }));
    } catch (error) {
      list.textContent = error.message;
    }
  }

  async function renderResource() {
    const content = document.querySelector("#resource-content");
    if (!content) return;

    const slug = pathname.split("/").filter(Boolean)[1];
    const loading = document.querySelector("#resource-loading");

    try {
      const { resource } = await api(`/api/resources/${slug}`);
      document.title = `${resource.name} · Øygarden IL`;
      document.querySelector("#resource-name").textContent = resource.name;
      document.querySelector("#resource-type").textContent =
        resource.type === "camera" ? "Camera" : "Shared resource";

      const statusCard = document.querySelector("#status-card");
      const holder = resource.currentHolder;
      statusCard.className = `status-card${holder ? " in-use" : ""}`;
      statusCard.replaceChildren();

      const statusTitle = document.createElement("h2");
      const statusDetail = document.createElement("p");
      if (holder) {
        statusTitle.textContent = `In possession of ${holder.name}`;
        statusDetail.textContent = `${holder.phone} · checked out ${formatDate(holder.checkedOutAt || resource.history[0]?.at)}`;
      } else {
        statusTitle.textContent = "Available";
        statusDetail.textContent = "This resource is currently at the club.";
      }
      statusCard.append(statusTitle, statusDetail);

      const primary = document.querySelector("#primary-action");
      const returnButton = document.querySelector("#return-action");
      if (holder) {
        primary.textContent = "Take over";
        document.querySelector("#action-help").textContent =
          `Take over from ${holder.name}, or mark the resource returned to the club.`;
        returnButton.hidden = false;
      } else {
        primary.textContent = "Check out";
        document.querySelector("#action-help").textContent =
          "Check out this resource and add your details to the public log.";
        returnButton.hidden = true;
      }

      primary.onclick = () => performAction(holder ? "takeover" : "checkout", resource);
      returnButton.onclick = () => performAction("return", resource);
      renderProfileSummary();
      renderHistory(resource.history);
      loading.hidden = true;
      content.hidden = false;
    } catch (error) {
      loading.textContent = error.message;
    }
  }

  function renderHistory(history) {
    const list = document.querySelector("#history-list");
    list.replaceChildren();

    if (!history.length) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "No possession changes have been recorded yet.";
      list.append(empty);
      return;
    }

    history.forEach((event) => {
      const item = document.createElement("article");
      item.className = "history-item";
      const marker = document.createElement("span");
      marker.className = "history-marker";
      const details = document.createElement("div");
      const title = document.createElement("strong");
      const contact = document.createElement("span");
      const time = document.createElement("span");
      time.className = "history-time";

      if (event.action === "checkout") {
        title.textContent = `Checked out by ${event.holder.name}`;
      } else if (event.action === "takeover") {
        title.textContent = `Taken over by ${event.holder.name}`;
      } else {
        title.textContent = `Returned to club by ${event.holder.name}`;
      }

      contact.textContent = event.holder.phone;
      time.textContent = formatDate(event.at);

      if (event.action === "takeover" && event.previousHolder) {
        const previous = document.createElement("span");
        previous.textContent = `Previous holder: ${event.previousHolder.name}`;
        details.append(title, contact, previous, time);
      } else {
        details.append(title, contact, time);
      }

      item.append(marker, details);
      list.append(item);
    });
  }

  function renderProfileSummary() {
    const summary = document.querySelector("#profile-summary");
    const profile = getProfile();
    summary.textContent = profile?.name
      ? `Your details: ${profile.name} · ${profile.phone}`
      : "Your details are not saved on this device yet.";
  }

  function openProfileDialog(onSaved) {
    const dialog = document.querySelector("#profile-dialog");
    const profile = getProfile();
    document.querySelector("#profile-name").value = profile?.name || "";
    document.querySelector("#profile-phone").value = profile?.phone || "";
    document.querySelector("#profile-error").textContent = "";
    dialog.dataset.pending = onSaved ? "true" : "false";
    dialog.returnValue = "";
    dialog.showModal();

    const form = document.querySelector("#profile-form");
    form.onsubmit = (event) => {
      event.preventDefault();
      const name = document.querySelector("#profile-name").value.trim();
      const phone = document.querySelector("#profile-phone").value.trim();
      if (!name || !phone) {
        document.querySelector("#profile-error").textContent =
          "Please enter both a name and phone number.";
        return;
      }

      saveProfile({ name, phone, deviceId: getOrCreateDeviceId() });
      dialog.close();
      renderProfileSummary();
      if (onSaved) onSaved();
    };
  }

  async function performAction(action, resource) {
    const profile = getProfile();
    if (!profile?.name || !profile?.phone) {
      openProfileDialog(() => performAction(action, resource));
      return;
    }

    try {
      const { resource: updated } = await api(`/api/resources/${resource.slug}/events`, {
        method: "POST",
        body: JSON.stringify({
          action,
          holder: {
            name: profile.name,
            phone: profile.phone,
            deviceId: profile.deviceId || getOrCreateDeviceId(),
          },
        }),
      });
      showToast(
        action === "return"
          ? "Resource marked as returned."
          : action === "takeover"
            ? "Possession transferred."
            : "Resource checked out.",
      );
      await renderResourceState(updated);
    } catch (error) {
      showToast(error.message);
    }
  }

  async function renderResourceState(resource) {
    const currentPath = pathname;
    window.history.replaceState({}, "", currentPath);
    const content = document.querySelector("#resource-content");
    content.hidden = true;
    document.querySelector("#resource-loading").hidden = false;
    document.querySelector("#resource-loading").textContent = "Updating…";
    await renderResource();
  }

  function setupProfileDialog() {
    const dialog = document.querySelector("#profile-dialog");
    if (!dialog) return;
    document.querySelector("#dialog-close").onclick = () => dialog.close();
    document.querySelector("#edit-profile").onclick = () => openProfileDialog();
  }

  async function setupAdmin() {
    const form = document.querySelector("#admin-form");
    if (!form) return;

    const adminKey = document.querySelector("#admin-key");
    const error = document.querySelector("#admin-error");

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      error.textContent = "";

      try {
        if (!adminKey.value) {
          throw new Error("Enter the admin key.");
        }

        const result = await api("/api/admin/resources", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${adminKey.value}`,
          },
          body: JSON.stringify({
            name: document.querySelector("#resource-name").value,
            slug: document.querySelector("#resource-slug").value,
            type: document.querySelector("#resource-type").value,
          }),
        });

        document.querySelector("#created-name").textContent = result.resource.name;
        const link = document.querySelector("#created-link");
        link.href = result.url;
        link.textContent = `Open ${result.url}`;
        document.querySelector("#admin-result").hidden = false;
        form.reset();
      } catch (requestError) {
        error.textContent = requestError.message;
      }
    });

    await renderAdminResources();
  }

  async function renderAdminResources() {
    const list = document.querySelector("#admin-resource-list");
    if (!list) return;

    const deleteError = document.querySelector("#delete-error");

    try {
      const { resources } = await api("/api/resources");
      if (!resources.length) {
        list.replaceChildren();
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = "No resources have been added yet.";
        list.append(empty);
        return;
      }

      list.replaceChildren(...resources.map((resource) => {
        const row = document.createElement("div");
        row.className = "admin-resource-row";

        const details = document.createElement("div");
        details.className = "admin-resource-details";
        const name = document.createElement("strong");
        name.textContent = resource.name;
        const slug = document.createElement("span");
        slug.textContent = `/${resource.slug}`;
        details.append(name, slug);

        const button = document.createElement("button");
        button.className = "button button-danger";
        button.type = "button";
        button.textContent = "Delete";
        button.addEventListener("click", async () => {
          deleteError.textContent = "";
          if (!window.confirm(`Delete "${resource.name}"? This cannot be undone.`)) {
            return;
          }

          try {
            const adminKey = document.querySelector("#admin-key");
            if (!adminKey.value) {
              throw new Error("Enter the admin key.");
            }

            await api(`/api/admin/resources/${encodeURIComponent(resource.slug)}`, {
              method: "DELETE",
              headers: {
                Authorization: `Bearer ${adminKey.value}`,
              },
            });
            await renderAdminResources();
          } catch (requestError) {
            deleteError.textContent = requestError.message;
          }
        });

        row.append(details, button);
        return row;
      }));
    } catch (requestError) {
      deleteError.textContent = requestError.message;
    }
  }

  renderOverview();
  renderResource();
  setupProfileDialog();
  setupAdmin();
})();
