import { Thread } from "@/components/assistant-ui/thread";
import { ThreadList } from "@/components/assistant-ui/thread-list";
import "./App.css";
import { MyRuntimeProvider } from "./MyModelAdapter";
import { DevToolsModal } from "@assistant-ui/react-devtools";

export default function App() {
  return (
    <MyRuntimeProvider>
      <DevToolsModal />
      <div className="app-shell">
        <aside className="app-sidebar">
          <ThreadList />
        </aside>
        <main className="app-main">
          <Thread />
        </main>
      </div>
    </MyRuntimeProvider>
  );
}
