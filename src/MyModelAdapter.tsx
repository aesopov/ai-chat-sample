"use client";

import {
  AssistantRuntimeProvider,
  Suggestions,
  useAui,
  useLocalRuntime,
} from "@assistant-ui/react";
import type { ReactNode } from "react";
import { SampleCapabilities } from "./SampleCapabilities";
import { MyModelAdapter } from "./openai-utils";

export function MyRuntimeProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const runtime = useLocalRuntime(MyModelAdapter, {
    maxSteps: 5,
  });

  const aui = useAui({
    // tools: Tools({ toolkit: myToolkit }),
    suggestions: Suggestions([
      "Get market price for BTCUSD",
      "Place a market buy for 0.02 BTCUSD",
      "Plan a swing strategy for AAPL",
    ]),
  });

  return (
    <AssistantRuntimeProvider aui={aui} runtime={runtime}>
      <SampleCapabilities />
      {children}
    </AssistantRuntimeProvider>
  );
}
