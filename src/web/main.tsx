import { createRoot } from "react-dom/client";
import { App } from "./App";
import { initToken } from "./api";
import { lang } from "./i18n";

initToken();
document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
createRoot(document.getElementById("root")!).render(<App />);
