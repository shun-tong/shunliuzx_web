const load = document.getElementById("load-game");
const frame = document.getElementById("game");

load.addEventListener("click", () => {
  frame.src = "./play/";
  frame.hidden = false;
  load.parentElement.hidden = true;
  frame.focus();
}, { once: true });
