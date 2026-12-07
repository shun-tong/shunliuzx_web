const canvas = document.getElementById("unity-canvas");
const loading = document.getElementById("loading");
const status = document.getElementById("status");
const progress = document.getElementById("progress");

function showError(error) {
  console.error(error);
  status.textContent = "游戏没能加载。请刷新页面重试，并确认浏览器支持 WebGL 2。";
  progress.hidden = true;
}

async function start() {
  const response = await fetch("./build.json");
  if (!response.ok) throw new Error("读取游戏配置失败：" + response.status);
  const { loader, ...config } = await response.json();
  const script = document.createElement("script");
  script.src = loader;
  script.addEventListener("error", showError, { once: true });
  script.addEventListener("load", async () => {
    try {
      await createUnityInstance(canvas, {
        ...config,
        devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      }, (value) => { progress.value = value; });
      loading.hidden = true;
    } catch (error) {
      showError(error);
    }
  }, { once: true });
  document.head.append(script);
}

start().catch(showError);
