import { defineAppSetup } from "@slidev/types";

const parseTime = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const formatTime = (mins: number) => {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}:${m.toString().padStart(2, "0")}`;
};

export default defineAppSetup(({ app }) => {
  const style = document.createElement("style");
  style.textContent = "#slidev-goto-dialog { display: none !important; }";
  document.head.appendChild(style);

  const startTime = import.meta.env.VITE_START_TIME || "14:00";
  const endTime = import.meta.env.VITE_END_TIME || "17:00";

  const start = parseTime(startTime);
  const end = parseTime(endTime);
  const phase2 = start + 30;
  const phase3 = phase2 + Math.round((end - phase2) / 2);

  app.config.globalProperties.$env = {
    baseUrl: import.meta.env.VITE_BASE_URL || "http://localhost:3000",
    startTime,
    endTime,
    phase2Time: formatTime(phase2),
    phase3Time: formatTime(phase3),
  };
});
