import { createRoot } from "react-dom/client";
import "@fontsource-variable/noto-sans-thai";
import { Awards } from "../components/awards";
import { siteName } from "../lib/branding";
import "./styles.css";

document.title = siteName;

const path = window.location.pathname.toLowerCase().replace(/\/$/, "");
const view = path === "/admin" ? "admin" : path === "/scores" ? "scores" : path === "" ? "vote" : null;

createRoot(document.getElementById("root")!).render(view ? <Awards view={view} /> :
  <main className="shell"><section className="empty"><h1>ไม่พบหน้านี้</h1>
    <a className="secondary" href="/">กลับไปหน้าโหวต</a></section></main>);
