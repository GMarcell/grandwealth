"use client"

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
} from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatCompactIDR, formatIDR } from "@/lib/utils"

const TOOLTIP_STYLE = {
  backgroundColor: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: "12px",
  fontSize: "12px",
  color: "var(--foreground)",
}

const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 12 }

/** Compact axis label that keeps the sign in front of the currency symbol. */
function axisTick(value: number) {
  if (value < 0) return `−${formatCompactIDR(Math.abs(value))}`
  return formatCompactIDR(value)
}

interface MonthlyData {
  month: string
  income: number
  expenses: number
  /** income − expenses for the month. */
  net?: number
  /** Balance carried in from the previous month (negative for a deficit). */
  carryIn?: number
  /** Running balance carried into the next month. */
  balance?: number
}

interface WealthItem {
  name: string
  value: number
}

/** Small line sample used in chart legends, so the dash pattern is visible. */
function LineKey({ color, dash, marker = true }: { color: string; dash?: string; marker?: boolean }) {
  return (
    <svg width="26" height="10" viewBox="0 0 26 10" aria-hidden="true" className="shrink-0">
      <line
        x1="1"
        y1="5"
        x2="25"
        y2="5"
        stroke={color}
        strokeWidth="2.5"
        strokeDasharray={dash}
        strokeLinecap="round"
      />
      {marker && <circle cx="13" cy="5" r="2.5" fill={color} />}
    </svg>
  )
}

function ChartLegend({ items }: { items: Array<{ label: string; node: React.ReactNode }> }) {
  return (
    <ul className="mt-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          {item.node}
          {item.label}
        </li>
      ))}
    </ul>
  )
}

export function MonthlyCashFlowChart({ data }: { data: MonthlyData[] }) {
  const latest = data.length > 0 ? data[data.length - 1] : null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Monthly Cash Flow</CardTitle>
        <p className="text-xs text-muted-foreground">
          Income and expenses per month, with the balance carried over from the previous month
          (surplus or deficit)
        </p>
      </CardHeader>
      <CardContent>
        <div
          className="h-64"
          role="img"
          aria-label="Line chart of monthly income, expenses, and carried balance"
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="month"
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                stroke="var(--border)"
              />
              <YAxis
                width={84}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                stroke="var(--border)"
                tickFormatter={axisTick}
              />
              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(value) => formatIDR(Number(value))} />
              <Line
                type="monotone"
                dataKey="income"
                isAnimationActive={false}
                stroke="var(--income)"
                strokeWidth={2.5}
                dot={{ r: 3, fill: "var(--income)", strokeWidth: 0 }}
                activeDot={{ r: 5 }}
                name="Income"
              />
              <Line
                type="monotone"
                dataKey="expenses"
                isAnimationActive={false}
                stroke="var(--expense)"
                strokeWidth={2.5}
                strokeDasharray="6 4"
                dot={{ r: 3, fill: "var(--expense)", strokeWidth: 0 }}
                activeDot={{ r: 5 }}
                name="Expenses"
              />
              <Line
                type="monotone"
                dataKey="balance"
                isAnimationActive={false}
                stroke="var(--primary)"
                strokeWidth={2.5}
                strokeDasharray="2 4"
                dot={false}
                name="Carried balance"
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <ChartLegend
          items={[
            { label: "Income (solid line)", node: <LineKey color="var(--income)" /> },
            {
              label: "Expenses (dashed line)",
              node: <LineKey color="var(--expense)" dash="6 4" />,
            },
            {
              label: "Carried balance (dotted line)",
              node: <LineKey color="var(--primary)" dash="2 4" marker={false} />,
            },
          ]}
        />
        {latest && latest.balance != null && (
          <p className="mt-3 text-xs text-muted-foreground">
            Balance carried into the next month:{" "}
            <span
              className={
                latest.balance >= 0 ? "font-medium text-income" : "font-medium text-expense"
              }
            >
              {latest.balance >= 0 ? "+" : "−"}
              {formatIDR(Math.abs(latest.balance))}
            </span>
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export interface NetWorthPoint {
  month: string
  label: string
  cash: number
  gold: number
  stocks: number
  debt: number
  assets: number
  total: number
}

export function NetWorthChart({ data }: { data: NetWorthPoint[] }) {
  if (data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Net Wealth Trend</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex h-64 items-center justify-center">
            <p className="text-sm text-muted-foreground">
              Add transactions to see your wealth trend.
            </p>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Net Wealth Trend</CardTitle>
        <p className="text-xs text-muted-foreground">
          Wallets + gold + stocks &minus; debt, month by month
        </p>
      </CardHeader>
      <CardContent>
        <div
          className="h-64"
          role="img"
          aria-label="Area chart of net wealth and debt by month"
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data}>
              <defs>
                <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="var(--primary)" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="debtFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--expense)" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="var(--expense)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                stroke="var(--border)"
              />
              <YAxis
                width={84}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                stroke="var(--border)"
                tickFormatter={axisTick}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(value, name) => [
                  formatIDR(Number(value)),
                  name === "total" ? "Net wealth" : name === "debt" ? "Debt" : String(name),
                ]}
              />
              <Area
                type="monotone"
                dataKey="debt"
                isAnimationActive={false}
                stroke="var(--expense)"
                strokeWidth={2}
                strokeDasharray="5 4"
                fill="url(#debtFill)"
                name="debt"
                dot={false}
              />
              <Area
                type="monotone"
                dataKey="total"
                isAnimationActive={false}
                stroke="var(--primary)"
                strokeWidth={2.5}
                fill="url(#netWorthFill)"
                name="total"
                dot={{ r: 3, fill: "var(--primary)", strokeWidth: 0 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <ChartLegend
          items={[
            { label: "Net wealth (solid line)", node: <LineKey color="var(--primary)" /> },
            { label: "Debt (dashed line)", node: <LineKey color="var(--expense)" dash="5 4" /> },
          ]}
        />
      </CardContent>
    </Card>
  )
}

function wealthPattern(name: string) {
  return name.toLowerCase() === "gold" ? "url(#wealthGoldPattern)" : "url(#wealthStocksPattern)"
}

function wealthSwatchStyle(name: string): React.CSSProperties {
  const gold = name.toLowerCase() === "gold"
  const stripe = gold ? "var(--gold)" : "var(--primary)"
  const base = gold ? "var(--gold-soft)" : "var(--primary-soft)"
  return {
    backgroundImage: `repeating-linear-gradient(45deg, ${stripe} 0 2px, ${base} 2px 6px)`,
    border: `1px solid ${stripe}`,
  }
}

export function WealthBreakdownChart({ data }: { data: WealthItem[] }) {
  if (data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Wealth Breakdown</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex h-64 items-center justify-center">
            <p className="text-sm text-muted-foreground">No data yet. Start adding your wealth!</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Wealth Breakdown</CardTitle>
        <p className="text-xs text-muted-foreground">
          Gold uses a hatched fill; stocks use a solid tint
        </p>
      </CardHeader>
      <CardContent>
        <div
          className="h-64"
          role="img"
          aria-label="Donut chart of wealth split between gold and stocks"
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <defs>
                <pattern
                  id="wealthGoldPattern"
                  width="8"
                  height="8"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width="8" height="8" fill="var(--gold-soft)" />
                  <line x1="0" y1="0" x2="0" y2="8" stroke="var(--gold)" strokeWidth="3" />
                </pattern>
                <pattern
                  id="wealthStocksPattern"
                  width="8"
                  height="8"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width="8" height="8" fill="var(--primary-soft)" />
                  <line x1="0" y1="0" x2="0" y2="8" stroke="var(--primary)" strokeWidth="2" />
                </pattern>
              </defs>
              <Pie
                data={data}
                cx="50%"
                cy="50%"
                innerRadius={58}
                outerRadius={96}
                paddingAngle={4}
                dataKey="value"
                isAnimationActive={false}
                stroke="var(--card)"
                strokeWidth={2}
              >
                {data.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={wealthPattern(entry.name)} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(value, _name, item) => [
                  formatIDR(Number(value)),
                  (item?.payload as WealthItem | undefined)?.name ?? "",
                ]}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <ul className="mt-3 flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs">
          {data.map((entry) => (
            <li key={entry.name} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 rounded-sm"
                style={wealthSwatchStyle(entry.name)}
              />
              <span className="text-muted-foreground">{entry.name}</span>
              <span className="font-medium text-foreground">{formatIDR(entry.value)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
