import {
  useAssistantInstructions,
  useAssistantTool,
} from "@assistant-ui/react";
import type { HumanQuestionnaire } from "./human-input-store";

const PRICE_BOOK: Record<string, number> = {
  BTCUSD: 68420.25,
  ETHUSD: 3541.8,
  SOLUSD: 171.42,
  AAPL: 214.17,
  TSLA: 191.62,
  NVDA: 1162.3,
  EURUSD: 1.0842,
};

function normalizeSymbol(symbol: unknown): string {
  return String(symbol ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function getMidPrice(symbol: string): number | null {
  return PRICE_BOOK[symbol] ?? null;
}

type MathOperation =
  | "sum"
  | "avg"
  | "min"
  | "max"
  | "product"
  | "diff"
  | "ratio"
  | "pct_change"
  | "weighted_avg";

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function calcResult(
  operation: MathOperation,
  values: number[],
  weights?: number[],
): number {
  if (values.length === 0) {
    throw new Error("values must not be empty");
  }

  if (operation === "sum") {
    return values.reduce((acc, value) => acc + value, 0);
  }

  if (operation === "avg") {
    return values.reduce((acc, value) => acc + value, 0) / values.length;
  }

  if (operation === "min") {
    return Math.min(...values);
  }

  if (operation === "max") {
    return Math.max(...values);
  }

  if (operation === "product") {
    return values.reduce((acc, value) => acc * value, 1);
  }

  if (operation === "diff") {
    if (values.length !== 2) {
      throw new Error("diff requires exactly 2 values");
    }
    return values[0] - values[1];
  }

  if (operation === "ratio") {
    if (values.length !== 2) {
      throw new Error("ratio requires exactly 2 values");
    }
    if (values[1] === 0) {
      throw new Error("ratio denominator must not be 0");
    }
    return values[0] / values[1];
  }

  if (operation === "pct_change") {
    if (values.length !== 2) {
      throw new Error("pct_change requires exactly 2 values");
    }
    if (values[0] === 0) {
      throw new Error("pct_change base value must not be 0");
    }
    return ((values[1] - values[0]) / values[0]) * 100;
  }

  if (operation === "weighted_avg") {
    if (!weights || weights.length !== values.length) {
      throw new Error("weighted_avg requires weights with same length as values");
    }
    const totalWeight = weights.reduce((acc, value) => acc + value, 0);
    if (totalWeight === 0) {
      throw new Error("weighted_avg total weight must not be 0");
    }

    const weightedTotal = values.reduce(
      (acc, value, index) => acc + value * (weights[index] ?? 0),
      0,
    );
    return weightedTotal / totalWeight;
  }

  throw new Error("unsupported operation");
}

type StrategyMode = "scalp" | "swing" | "position" | "general";

function detectStrategyMode(objective: string): StrategyMode {
  const normalized = objective.toLowerCase();

  if (/(scalp|intraday|minute|microstructure|high frequency)/.test(normalized)) {
    return "scalp";
  }

  if (/(swing|days|week|breakout|pullback)/.test(normalized)) {
    return "swing";
  }

  if (/(position|monthly|long term|macro|carry|invest)/.test(normalized)) {
    return "position";
  }

  return "general";
}

function getStrategyQuestionnaire(
  mode: StrategyMode,
  objective: string,
  symbol: string,
): HumanQuestionnaire {
  if (mode === "scalp") {
    return {
      kind: "questionnaire",
      title: "Strategy planner: scalp",
      description:
        "Define execution constraints so we can build a fast intraday playbook.",
      submitLabel: "Build scalp plan",
      questions: [
        {
          id: "objective",
          label: "Objective",
          defaultValue: objective,
          required: true,
        },
        {
          id: "symbol",
          label: "Primary symbol",
          defaultValue: symbol,
          required: true,
        },
        {
          id: "session",
          label: "Trading session",
          placeholder: "e.g. NY open first 90 minutes",
          required: true,
        },
        {
          id: "max_hold_minutes",
          label: "Maximum hold time (minutes)",
          placeholder: "e.g. 12",
        },
      ],
    };
  }

  if (mode === "swing") {
    return {
      kind: "questionnaire",
      title: "Strategy planner: swing",
      description:
        "Capture directional thesis, invalidation, and risk budget.",
      submitLabel: "Build swing plan",
      questions: [
        {
          id: "objective",
          label: "Objective",
          defaultValue: objective,
          required: true,
        },
        {
          id: "symbol",
          label: "Primary symbol",
          defaultValue: symbol,
          required: true,
        },
        {
          id: "holding_period",
          label: "Expected holding period",
          placeholder: "e.g. 3-10 trading days",
        },
        {
          id: "invalidation",
          label: "Invalidation condition",
          multiline: true,
          required: true,
        },
      ],
    };
  }

  if (mode === "position") {
    return {
      kind: "questionnaire",
      title: "Strategy planner: position",
      description:
        "Set long-horizon thesis, risk boundaries, and rebalance cadence.",
      submitLabel: "Build position plan",
      questions: [
        {
          id: "objective",
          label: "Objective",
          defaultValue: objective,
          required: true,
        },
        {
          id: "symbol",
          label: "Primary symbol",
          defaultValue: symbol,
          required: true,
        },
        {
          id: "thesis",
          label: "Core thesis",
          multiline: true,
          required: true,
        },
        {
          id: "rebalance_cadence",
          label: "Rebalance cadence",
          placeholder: "e.g. bi-weekly",
        },
      ],
    };
  }

  return {
    kind: "questionnaire",
    title: "Strategy planner",
    description: "Answer a few questions to generate a structured trading plan.",
    submitLabel: "Build strategy",
    questions: [
      {
        id: "objective",
        label: "Objective",
        defaultValue: objective,
        required: true,
      },
      {
        id: "symbol",
        label: "Primary symbol",
        defaultValue: symbol,
        required: true,
      },
      {
        id: "timeframe",
        label: "Decision timeframe",
        placeholder: "e.g. 15m, 4h, 1d",
      },
      {
        id: "risk_constraints",
        label: "Risk constraints",
        multiline: true,
      },
    ],
  };
}

function getStrategySteps(mode: StrategyMode): string[] {
  if (mode === "scalp") {
    return [
      "Define liquidity and spread filters before entry",
      "Use tool-based calculations for size, stop, and take-profit levels",
      "Exit on either objective hit or strict time stop",
    ];
  }

  if (mode === "swing") {
    return [
      "Confirm directional setup and invalidation levels",
      "Compute risk-adjusted position size via calculator tool",
      "Review daily and trail risk as structure evolves",
    ];
  }

  if (mode === "position") {
    return [
      "Document macro thesis and key disconfirming signals",
      "Stagger entries and compute blended cost with calculator tool",
      "Rebalance on schedule and enforce portfolio risk caps",
    ];
  }

  return [
    "Define setup, invalidation, and exit conditions",
    "Calculate sizing and target metrics via calculator tool",
    "Execute, monitor, and log outcomes for review",
  ];
}

export function SampleCapabilities() {
  useAssistantInstructions(
    "You are a trading AI assistant. Always use tools for market prices, order actions, strategy planning, and ALL arithmetic. Never do math in plain text. If user asks for sums, averages, notional, PnL, percentages, ratios, risk sizing, or any numeric computation, call `calc_math` first and use that result. Use `get_market_price` for quotes. Use `place_order` only for explicit trade intents. Use `plan_strategy` when user asks for a strategy or planning help.",
  );

  useAssistantTool({
    toolName: "get_market_price",
    type: "frontend",
    description:
      "Get latest mock market quote for a tradable symbol (mid, bid, ask).",
    parameters: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "Ticker like BTCUSD, AAPL" },
        venue: { type: "string", description: "Optional exchange or venue" },
      },
      required: ["symbol"],
      additionalProperties: false,
    },
    execute: async ({ symbol, venue }) => {
      const normalizedSymbol = normalizeSymbol(symbol);
      const mid = getMidPrice(normalizedSymbol);

      if (!mid) {
        return {
          ok: false,
          error: `Unknown symbol: ${normalizedSymbol || "<empty>"}`,
          supportedSymbols: Object.keys(PRICE_BOOK),
        };
      }

      const spreadBps = normalizedSymbol.endsWith("USD") ? 5 : 8;
      const halfSpread = (mid * spreadBps) / 10000 / 2;

      return {
        ok: true,
        symbol: normalizedSymbol,
        venue: String(venue ?? "SIM"),
        quote: {
          bid: Number((mid - halfSpread).toFixed(6)),
          ask: Number((mid + halfSpread).toFixed(6)),
          mid: Number(mid.toFixed(6)),
        },
        asOf: new Date().toISOString(),
      };
    },
  });

  useAssistantTool({
    toolName: "calc_math",
    type: "frontend",
    description:
      "Perform arithmetic and financial math operations. Use this for ALL calculations instead of mental math.",
    parameters: {
      type: "object",
      properties: {
        operation: {
          type: "string",
          enum: [
            "sum",
            "avg",
            "min",
            "max",
            "product",
            "diff",
            "ratio",
            "pct_change",
            "weighted_avg",
          ],
        },
        values: {
          type: "array",
          items: { type: "number" },
          minItems: 1,
        },
        weights: {
          type: "array",
          items: { type: "number" },
        },
      },
      required: ["operation", "values"],
      additionalProperties: false,
    },
    execute: async ({ operation, values, weights }) => {
      const mathOperation = String(operation ?? "") as MathOperation;
      const parsedValues = Array.isArray(values)
        ? values.map(asNumber).filter(Number.isFinite)
        : [];
      const parsedWeights = Array.isArray(weights)
        ? weights.map(asNumber).filter(Number.isFinite)
        : undefined;

      if (parsedValues.length === 0) {
        return {
          ok: false,
          error: "values must contain at least one valid number",
        };
      }

      try {
        const result = calcResult(mathOperation, parsedValues, parsedWeights);
        return {
          ok: true,
          operation: mathOperation,
          values: parsedValues,
          ...(parsedWeights ? { weights: parsedWeights } : {}),
          result,
        };
      } catch (error) {
        return {
          ok: false,
          operation: mathOperation,
          error: error instanceof Error ? error.message : "calculation failed",
        };
      }
    },
  });

  useAssistantTool({
    toolName: "place_order",
    type: "frontend",
    description:
      "Place a simulated order and return execution estimate. Use only on explicit user intent to trade.",
    parameters: {
      type: "object",
      properties: {
        symbol: { type: "string" },
        side: { type: "string", enum: ["buy", "sell"] },
        quantity: { type: "number", minimum: 0 },
        orderType: { type: "string", enum: ["market", "limit"] },
        limitPrice: { type: "number", minimum: 0 },
        timeInForce: { type: "string", enum: ["GTC", "IOC", "FOK"] },
      },
      required: ["symbol", "side", "quantity", "orderType"],
      additionalProperties: false,
    },
    execute: async ({
      symbol,
      side,
      quantity,
      orderType,
      limitPrice,
      timeInForce,
    }) => {
      const normalizedSymbol = normalizeSymbol(symbol);
      const orderSide = String(side ?? "").toLowerCase();
      const normalizedOrderType = String(orderType ?? "").toLowerCase();
      const qty = asNumber(quantity);
      const refPrice = getMidPrice(normalizedSymbol);

      if (!refPrice) {
        return {
          ok: false,
          error: `Unknown symbol: ${normalizedSymbol || "<empty>"}`,
        };
      }

      if (!(orderSide === "buy" || orderSide === "sell")) {
        return { ok: false, error: "side must be buy or sell" };
      }

      if (!(normalizedOrderType === "market" || normalizedOrderType === "limit")) {
        return { ok: false, error: "orderType must be market or limit" };
      }

      if (!Number.isFinite(qty) || qty <= 0) {
        return { ok: false, error: "quantity must be a positive number" };
      }

      const now = new Date().toISOString();
      const orderId = `SIM-${Date.now()}`;

      if (normalizedOrderType === "limit") {
        const px = asNumber(limitPrice);
        if (!Number.isFinite(px) || px <= 0) {
          return { ok: false, error: "limitPrice must be provided for limit orders" };
        }

        const wouldFill =
          orderSide === "buy" ? px >= refPrice : px <= refPrice;

        return {
          ok: true,
          status: wouldFill ? "filled" : "accepted",
          orderId,
          symbol: normalizedSymbol,
          side: orderSide,
          quantity: qty,
          orderType: normalizedOrderType,
          timeInForce: String(timeInForce ?? "GTC"),
          referencePrice: refPrice,
          limitPrice: px,
          estimatedNotional: Number((qty * px).toFixed(6)),
          filledPrice: wouldFill ? px : null,
          timestamp: now,
          note: "Simulated execution only; no live broker routing.",
        };
      }

      const slippageBps = orderSide === "buy" ? 4 : -4;
      const fillPrice = refPrice * (1 + slippageBps / 10000);

      return {
        ok: true,
        status: "filled",
        orderId,
        symbol: normalizedSymbol,
        side: orderSide,
        quantity: qty,
        orderType: normalizedOrderType,
        timeInForce: String(timeInForce ?? "IOC"),
        referencePrice: refPrice,
        filledPrice: Number(fillPrice.toFixed(6)),
        estimatedNotional: Number((qty * fillPrice).toFixed(6)),
        timestamp: now,
        note: "Simulated execution only; no live broker routing.",
      };
    },
  });

  useAssistantTool({
    toolName: "plan_strategy",
    type: "frontend",
    description:
      "Collect strategy constraints from the user and generate a structured trading playbook.",
    parameters: {
      type: "object",
      properties: {
        objective: { type: "string", description: "Trading objective" },
        symbol: { type: "string", description: "Primary instrument" },
      },
      required: ["objective", "symbol"],
      additionalProperties: false,
    },
    execute: async ({ objective, symbol }) => {
      const normalizedObjective = String(objective ?? "").trim();
      const normalizedSymbol = normalizeSymbol(symbol);
      const mode = detectStrategyMode(normalizedObjective);
      const questionnaire = getStrategyQuestionnaire(
        mode,
        normalizedObjective,
        normalizedSymbol,
      );

      const requiredInputs = questionnaire.questions.map((question) => ({
        id: question.id,
        label: question.label,
        required: Boolean(question.required),
        placeholder: question.placeholder ?? "",
      }));

      return {
        ok: true,
        mode,
        symbol: normalizedSymbol,
        objective: normalizedObjective,
        requiredInputs,
        steps: getStrategySteps(mode),
        requiredCalculations: [
          "Position size from risk budget",
          "Risk-reward ratio",
          "Expected value per trade",
          "Portfolio exposure concentration",
        ],
        summary: `Strategy planning draft ready (${mode}) for ${normalizedSymbol}.`,
      };
    },
  });

  return null;
}
