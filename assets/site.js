// Legacy status page only.
document.body.dataset.theme = localStorage.getItem("sl-theme") || "wolf";
for (const button of document.querySelectorAll("[data-theme-set]")) {
  button.onclick = () => {
    document.body.dataset.theme = button.dataset.themeSet;
    localStorage.setItem("sl-theme", button.dataset.themeSet);
  };
}
