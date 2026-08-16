# DSH rc.6 Client-Plugin Research: Building a "Shell" Conversation View Tab

Root: `D:\Programming\1.IDE_Tools\NodeJS\npm_cache\_npx\1e7f6d9597241db0\node_modules\@deepseek-ai\`
All paths below are relative to that root unless absolute. Version verified: every package.json examined is `0.1.0-rc.6`.

---

## 1. `dsh-client-ui-trajectory` — THE reference implementation

Files:
- `dsh-client-ui-trajectory/package.json`
- `dsh-client-ui-trajectory/lib/client.js` (bundled; quoted line numbers refer to this file)
- `dsh-client-ui-trajectory/lib/types/client/index.d.ts` (public client types)
- `dsh-client-ui-trajectory/lib/types/client/TrajectoryView.d.ts` (component props)
- `dsh-client-ui-trajectory/lib/types/client/trajectory-record.d.ts` (record/cell types)

### 1.1 package.json `dsh.client` metadata (verbatim, `package.json` lines 32–41)

```json
"dsh": {
    "client": {
      "inject": [
        "@deepseek-ai/dsh-client-locale",
        "@deepseek-ai/dsh-client-runtime",
        "@deepseek-ai/dsh-client-ui-conversation"
      ],
      "platform": "web"
    }
  }
```

### 1.2 Plugin entry — `inject` and `apply` (verbatim, `lib/client.js` lines 7313–7362)

The bundle is `window.__ModuleLoader__.load({ id: "@deepseek-ai/dsh-client-ui-trajectory", factory: (require) => {...} })` and exports `{ apply, inject }`. The runtime inject list:

```js
/** Required services: the conversation slot, registries, ordinary Session paging, and the locale service. */
const inject = [
    "slots",
    "conversationEvents",
    "conversationViews",
    "sessions",
    "locale"
];
```

The `apply` body (verbatim, lines 7327–7362):

```js
function apply(ctx) {
    ctx.effect(() => ctx.locale.register(NS, {
        zh,
        en
    }), "ui-trajectory: dictionaries");
    const t = ctx.locale.bind(NS);
    const duration = createTrajectoryDurationStore();
    registerTrajectoryMessageDefinitions(ctx);
    registerTrajectoryRequestHeaderDefinition(ctx);
    registerTrajectoryAssistantDefinition(ctx);
    registerTrajectoryToolDefinition(ctx);
    registerTrajectoryCompactionDefinitions(ctx);
    registerTrajectoryConversationView(ctx);
    ctx.slots.inject("conversation.view", () => ctx.slots.register({
        name: "conversation.view",
        id: "trajectory",
        order: 10,
        locale: NS,
        label: () => t("view.trajectory"),
        inject: (sessionId) => {
            const session = ctx.sessions.binding(sessionId)?.session;
            if (session === void 0) throw new Error(`ui-trajectory: session "${sessionId}" is unavailable`);
            return {
                hooks: { duration },
                loadOlder: async () => {
                    const before = session.getSnapshot().views.get("trajectory");
                    await session.loadOlder();
                    return session.getSnapshot().views.get("trajectory") !== before;
                },
                setActualDuration: (value) => {
                    duration.set(value);
                }
            };
        }
    }, TrajectoryView));
}
```

Key facts:
- **It registers into two registries and one slot**, all with `ctx.<service>.<method>`:
  - `ctx.conversationEvents.register(definition)` — five "Definition" state machines (tool, assistant, message, request-header, compaction).
  - `ctx.conversationViews.register(viewDefinition)` — one view target builder.
  - `ctx.slots.inject("conversation.view", () => ctx.slots.register({...}, TrajectoryView))` — the tab. `slots.inject` waits for the `conversation.view` slot to be declared by ui-conversation, then registers the entry into it; the whole registration rides the caller's fiber so unload removes the tab.
- It declares **no service**; `package.json` description literally says "pure-consumer plugin registering into the conversation ViewMap (no service)".

### 1.3 The view-registry contribution (verbatim, `lib/client.js` lines 851–863)

```js
/** Trajectory target factory preserving the existing stage-oriented view model. */
const trajectoryViewDefinition = {
    target: "trajectory",
    create: () => new TrajectorySnapshotBuilder()
};
/**
* Register the stage-oriented Trajectory target builder.
*
* @param ctx - Plugin context receiving the view Definition.
*/
function registerTrajectoryConversationView(ctx) {
    ctx.conversationViews.register(trajectoryViewDefinition);
}
```

`TrajectorySnapshotBuilder` (lines 741–850) implements the engine `ConversationViewBuilder` contract: `empty`, `replace(input)` (full window rebuild → `snapshot()`), `apply(input)` (incremental upserts → `snapshot()`), where `snapshot()` returns the view snapshot:

```js
{
    eventNodes: finalized,          // records sorted by seq
    eventLocations,                 // Map<node.seq, ConversationLocation>
    requests,                       // assistant/compaction request ledger
    callSchemas,                    // Map<callId, ToolSchema>
    partial,                        // PartialAssistant | null
    runningCalls
}
```

### 1.4 The event-Definition contribution (verbatim, `lib/client.js` lines 1050–1110)

This is the tool lifecycle — the exact pattern the Shell tab will copy:

```js
/** Trajectory-owned root Tool lifecycle with nested Code Dispatch calls. */
const trajectoryToolDefinition = {
    kind: "trajectory-tool-call",
    target: "trajectory",
    match: (event) => {
        if (event.type === "tool/call") return {
            id: String(event.data.callId),
            role: "start"
        };
        if (event.type === "tool/result") return {
            id: String(event.data.message.source.callId),
            role: "update"
        };
        if (event.type === "tool/code-dispatch-start" || event.type === "tool/code-dispatch") {
            const rootCallId = event.data.rootCallId;
            return typeof rootCallId === "string" && rootCallId !== "" ? {
                id: rootCallId,
                role: "update"
            } : null;
        }
        return null;
    },
    start: (_context, match) => {
        const root = rootCall(match);
        return {
            rootId: root.callId,
            calls: new Map([[root.callId, root]]),
            children: /* @__PURE__ */ new Map(),
            parents: /* @__PURE__ */ new Map()
        };
    },
    update: (context, match) => {
        if (match.event.type !== "tool/result") return updateDispatch(context.state, match);
        const previous = context.state.calls.get(context.state.rootId);
        const result = rootResult(match, previous !== void 0 && !("kind" in previous) ? previous : void 0);
        if (result === void 0) return context.state;
        const calls = new Map(context.state.calls);
        calls.set(context.state.rootId, result);
        return {
            ...context.state,
            calls
        };
    },
    buildViewNode: (context) => {
        const state = context.state ?? fallbackState(context);
        if (state === void 0) return null;
        const root = projectCall(state, state.rootId, interruption(context));
        if (root === void 0) return null;
        return trajectoryNode(context, context.start?.event.seq ?? ("kind" in root ? root.seq : context.matches[0]?.event.seq ?? 0), {
            kind: "tool",
            root
        });
    }
};
/**
* Register the Trajectory Tool lifecycle.
*
* @param ctx - Plugin context receiving the Definition.
*/
function registerTrajectoryToolDefinition(ctx) {
    ctx.conversationEvents.register(trajectoryToolDefinition);
}
```

How records are built from events — `rootCall` (lines 867–879) and `rootResult` (lines 880–901):

```js
function rootCall(match) {
    if (match.event.type !== "tool/call") throw new Error("trajectory-tool-call start requires tool/call");
    return {
        callId: String(match.event.data.callId),
        name: match.event.data.name,
        argsRaw: match.event.data.arguments,
        turn: match.event.data.turn,
        step: match.event.data.step,
        time: match.event.time,
        callView: match.view?.for === "call" ? match.view.view : null,
        subCalls: []
    };
}
function rootResult(match, previous) {
    if (match.event.type !== "tool/result") return void 0;
    const result = match.event.data.message.content[0];
    return {
        kind: "tool-result",
        seq: match.event.seq,
        time: match.event.time,
        callId: String(match.event.data.message.source.callId),
        call: previous === void 0 ? null : {
            name: previous.name,
            argsRaw: previous.argsRaw
        },
        callTime: previous?.time ?? null,
        content: result.content,
        isError: result.isError === true,
        ...match.event.data.error === void 0 ? {} : { error: match.event.data.error },
        meta: match.event.data.meta,
        callView: previous?.callView ?? null,
        resultView: match.view?.for === "result" ? match.view.view : null,
        subCalls: []
    };
}
```

### 1.5 What the view component receives (verbatim types, `lib/types/client/TrajectoryView.d.ts`)

```ts
/** Session-bound controls not already supplied by the conversation view slot. */
export interface TrajectoryViewInjected {
    hooks: {
        duration: SnapshotStore<boolean>;
    };
    loadOlder: () => Promise<boolean>;
    setActualDuration: (actualDuration: boolean) => void;
}
export declare function TrajectoryView({ useSession, useDuration, loadOlder, setActualDuration, inspect, onInspectDone, t, }: ConvViewProps & InjectFace<TrajectoryViewInjected> & PropsLocale<'trajectory'>): import("react").JSX.Element;
```

Component signature in the bundle (line 7006): `function TrajectoryView({ useSession, useDuration, loadOlder, setActualDuration, inspect, onInspectDone, t })`.

Prop composition (four shares):
- **Runtime/standard share** — `ConvViewProps = PropsRuntime<'conversation.view'>`, which is the SlotMap owner share (`ConvViewOwnerProps` = `{ inspect?: { callId: CallId } | null; onInspectDone?: () => void }`) **plus the framework session standard kit** `useSession: SnapshotSelectorHook<ConversationSnapshot>`, `sessionId: SessionId`, `useProjection: UseProjection` (runtime merges these; see §3), plus global `useSessions`/`useWorkspaces`.
- **Inject share** — from the `inject: (sessionId) => {...}` factory in the register call: `hooks.duration` becomes the `useDuration` selector hook; `loadOlder`, `setActualDuration` arrive verbatim.
- **Locale share** — `t: TranslateNS<'trajectory'>` because the registration declared `locale: NS`.
- The owner share `inspect`/`onInspectDone` is passed by the render site (`ConversationSession` passes `{ inspect, onInspectDone }`, see §2.4).

### 1.6 How it subscribes to session state (not events!)

The plugin never attaches a listener to an event stream. It registers Definitions + a view builder; the engine calls them. The component subscribes to the **session snapshot** via the standard hook (line 7020):

```js
const inspection = useSession((snapshot) => snapshot.views.get("trajectory") ?? EMPTY_TRAJECTORY_SNAPSHOT);
```

`snapshot.views` is a `ConversationViewSnapshotStore` (keyed by view target); `useSession` is a `useSyncExternalStore`-style selector hook over `ObservableSnapshot<ConversationSnapshot>` (the Session object; see §3.3). Also used from the snapshot (lines 7021–7023):

```js
const historyLoading = useSession((snapshot) => snapshot.openState === "loading");
const olderHistoryLoading = useSession((snapshot) => snapshot.loadingOlder);
const hasOlderHistory = useSession((snapshot) => snapshot.hasMore);
```

### 1.7 Live vs replay — the plugin cannot tell, and does not need to

The engine (`ConversationNodeAssembler`, see §3.4) feeds both replay (window replace on open/resync/gap-repair → `builder.replace`) and live appends (`append` → `builder.apply`) through the **same** match/start/update/`buildViewNode` pipeline. The view builder distinguishes only *full replace* vs *incremental upsert* (structural vs value change; `anchorSeq` comparison, lines 752–767). No "live/replay" flag exists on `SessionEvent` or on `ConversationMatch`.

### 1.8 Session switching

The tab is a **session-scope slot**: the framework remounts the entry per session (`SessionProvider` children keyed by `sessionId`), so the component re-mounts and `useSession` re-binds to the new session's snapshot. The inject factory is re-run per session id (`inject: (sessionId) => ...`); it resolves the session face via `ctx.sessions.binding(sessionId)?.session` and throws if absent (line 7348). History paging goes through the same face: `session.getSnapshot()` / `session.loadOlder()` (lines 7352–7354).

### 1.9 Rendering

- React 18 (`react/jsx-runtime`, `react-dom`) — the bundle imports `react`, `react-dom`, `@tanstack/react-virtual`.
- CSS Modules compiled into the bundle; styles injected at materialization as `<style data-plugin="@deepseek-ai/dsh-client-ui-trajectory" data-plugin-css="...">` tags (the claimStyles mechanism in `dsh-client-modules/lib/client.js`).
- Styling uses theme tokens: `var(--dsw-alias-*)` (e.g. `--dsw-alias-border-l2`, `--dsw-alias-bg-base`, `--dsw-alias-label-primary/secondary/tertiary`, `--dsw-alias-markdown-code-block`, `--dsw-alias-state-error-primary`) and `var(--ds-font-family-code)` — see §5.
- Locale via the injected `t`; dictionaries registered with `ctx.locale.register(NS, { zh, en })` (trajectory's `NS = "trajectory"`, label key `"view.trajectory": "轨迹" | "Trajectory"`).

---

## 2. `dsh-client-ui-conversation` — the `conversation.view` ring & conversation events

Files:
- `dsh-client-ui-conversation/lib/client.js` (bundled)
- `dsh-client-ui-conversation/lib/types/client/contract/views.d.ts`
- `dsh-client-ui-conversation/lib/types/client/contract/slots.d.ts`
- `dsh-client-ui-conversation/lib/types/client/service.d.ts`
- `dsh-client-ui-conversation/lib/types/client/conversation-nodes/tool.d.ts`

**Important:** `conversationViews` and `conversationEvents` are NOT provided by ui-conversation — they are **dsh-client-runtime services** (`ConversationViewRegistry` / `ConversationEventRegistry` provided under those names on `ctx`). ui-conversation is the consumer/declarer of the slot ring and the `conversation` service. See §3.

### 2.1 The `conversation.view` slot declaration (verbatim, `contract/slots.d.ts` lines 71–82)

```ts
/**
 * The conversation view ring: one list entry per view tab (chat here;
 * trajectory/waterfall from ui-trajectory), rendered one-at-a-time by
 * the session body via `only: <active id>`. Declared by this package's
 * body entry (declaring is claiming). Session scope: views read the
 * conversation snapshot through the standard kit.
 */
'conversation.view': {
    kind: 'list';
    scope: 'session';
    owner: ConvViewOwnerProps;
};
```

Owner share (same file, lines 330–343):

```ts
export interface ConvViewOwnerProps {
    /** One-shot inspect request from another view (chat's Inspect button); null when idle. */
    inspect?: {
        callId: CallId;
    } | null;
    /** Acknowledge the inspect request once applied (clears the store field). */
    onInspectDone?: () => void;
}
```

Full component props base (lines 437–445):

```ts
export type ConvViewProps = PropsRuntime<'conversation.view'>;
```

### 2.2 Who declares the slot: the `conversation.session` registration (verbatim, `client.js` lines 9585–9602)

```js
slots.register({
    name: "conversation.session",
    children: { "conversation.view": {
        kind: "list",
        scope: "session"
    } },
    store: chatStore,
    inject: (sessionId, _actions) => {
        const conversation = concreteConversation(ctx);
        return {
            views,
            releaseSessionImages: (id) => {
                conversation.releaseSessionImages(id);
            },
            bindDraftMirror: (write) => inputHub.shell(sessionId).bindMirror(write)
        };
    }
}, ConversationSession);
```

### 2.3 How the tab ring is assembled — the `views` ledger (verbatim, `client.js` lines 9484–9501)

```js
const chatScrollPositions = /* @__PURE__ */ new Map();
const viewTabs = () => {
    const tabs = [];
    for (const entry of slots.entries("conversation.view")) {
        /* v8 ignore next -- unreachable: list registration validates id at load. */
        if (entry.options.id === void 0) continue;
        tabs.push({
            id: entry.options.id,
            label: (0, _deepseek_ai_dsh_client_ui_slots.resolveSlotLabel)(entry.options.label) ?? entry.options.id
        });
    }
    return tabs;
};
const views = {
    list: viewTabs,
    subscribe: (fn) => slots.subscribe("conversation.view", fn),
    version: () => slots.getVersion("conversation.view")
};
```

So a tab = one list entry of `conversation.view` with `id` + `order` + `label` (label may be a thunk `() => t(...)`, resolved by `resolveSlotLabel`). `ViewTab` type (`contract/views.d.ts` lines 11–18):

```ts
export interface ViewTab {
    id: string;
    label: string;
}
```

### 2.4 How a view is rendered inside the conversation page

Active-view resolution + render site (verbatim, `client.js` lines 6914–6919, 7017–7045):

```js
/** Strict per-session header/body content inserted into the resident conversation layout. */
const DEFAULT_VIEW_ID = "chat";
/** Resolve by id and keep stale persisted selections on the stable Chat fallback. */
function resolveActiveView(tabs, selectedId) {
    const requestedId = selectedId ?? DEFAULT_VIEW_ID;
    return tabs.find((view) => view.id === requestedId) ?? tabs.find((view) => view.id === DEFAULT_VIEW_ID);
}
```

```js
function ConversationSession({ sessionId, useSession, useInput, inputActions, useStore, actions, renderSlot, views, bindDraftMirror, releaseSessionImages }) {
    (0, react.useSyncExternalStore)(views.subscribe, views.version);
    const active = resolveActiveView(views.list(), useStore((s) => s.view));
    ...
    if (blank && composerPhase === "blank") return null;
    return (0, react_jsx_runtime.jsx)("div", {
        className: ConversationRoot_module_css_default.viewArea,
        children: active !== void 0 && renderSlot("conversation.view", {
            inspect,
            onInspectDone: () => {
                actions.setInspect(null);
            }
        }, { only: active.id })
    });
}
```

`only: active.id` filters the list slot to the one active entry. The persisted active view id lives in the shared per-session chat store (`ChatStoreState.view: string | null`, `contract/views.d.ts` lines 23–38). The header renders the tab buttons (`ConversationSessionHeader`, lines 6949–7009): `tabs.length > 1` → a `role="tablist"` with one `role="tab"` button per tab; click calls `actions.setView(viewTab.id)`.

The shipped **chat** entry registers as `name: "conversation.view", id: "chat", order: 0, label: () => t("view.chat")` (lines 9710–9761).

### 2.5 The conversation events service shape

`conversationEvents` = `ConversationEventRegistry` (runtime). Registration API (`dsh-client-runtime/lib/types/client/conversation/event-registry.d.ts`):

```ts
export declare class ConversationEventRegistry extends ConversationDefinitionRegistry<ConversationNodeDefinition> {
    register(definition: ConversationNodeDefinition): () => void;      // unique by kind, idempotent disposer
    registerFallback(definition: ConversationNodeDefinition): () => void;
    fallbackEntry(): ConversationNodeDefinition | undefined;
}
```

`ConversationViewRegistry` (view-registry.d.ts):

```ts
export declare class ConversationViewRegistry extends ConversationDefinitionRegistry<ConversationViewDefinition> {
    register(definition: ConversationViewDefinition): () => void;      // unique by target
}
```

Both are `Service` subclasses; both `entries()` in registration order and `subscribe(listener)` (definition-registry.d.ts). The `ConversationNodeDefinition` / `ConversationViewDefinition` contract types are in `dsh-client-runtime/lib/types/client/contract/conversation.d.ts` — quoted in §3.5 below.

### 2.6 Tool event types on the wire — exact shapes

Defined in `dsh-session/lib/types/types.d.ts` (the `SessionEventMap`). The event envelope (lines 420–452):

```ts
export type SessionEvent<T extends SessionEventType = SessionEventType> = {
    [K in SessionEventType]: {
        type: K;
        seq: number;        // Monotonic sequence number within the session.
        time: number;       // Unix epoch milliseconds.
        data: SessionEventMap[K];
        ignorable?: true;
    } & (K extends SurfaceEventType ? {
        sourceEventSeqs?: number[];
        surfaceOp?: SurfaceOp;
    } : object);
}[T];
```

`tool/call` (lines 281–292) — **no `command` field; the command lives inside the raw `arguments` JSON string**:

```ts
/**
 * The model requested one tool invocation: `name` with the raw `arguments`
 * JSON string exactly as the model produced it (unparsed). `callId` pairs the
 * call with its `tool/result`.
 */
'tool/call': {
    turn: number;
    step: number;
    callId: CallId;
    name: string;
    arguments: string;
};
```

`tool/result` (lines 294–313) — **no stdout/stderr/exitCode fields; output lives in `message.content` blocks**:

```ts
'tool/result': {
    turn: number;
    step: number;
    message: ToolResultMessage;
    error?: {
        name: string;
        code: string;
    };
    meta?: JsonValue;
};
```

`ToolResultMessage` / content blocks (`dsh-llm/lib/types/message.d.ts` lines 139–144, and `dsh-llm/lib/types/types.d.ts` lines 60–89):

```ts
export interface ToolResultMessage extends Message {
    readonly role: 'user';
    readonly content: [ToolResultBlock];
    readonly source: ToolMessageSource;   // { kind: 'tool'; callId: CallId }
}

export interface ToolCallBlock {
    type: 'tool-call';
    id: CallId;            // provider-issued call id; correlates with the tool result
    name: string;
    arguments: string;     // raw JSON string as produced by the model
}
export interface ToolResultBlock {
    type: 'tool-result';
    toolCallId: CallId;
    content: ContentBlock[];
    isError?: boolean;
}
// ContentBlock = { type:'text', text } | { type:'reasoning', text } | { type:'image', attachment } | { type:'tool-call', ... } | { type:'tool-result', ... }
```

So a Shell tab parses: `event.data.message.content[0]` (a `ToolResultBlock`) → `content` (array of `TextBlock`/`ReasoningBlock` …), `isError`, plus `event.data.error` and `event.data.meta`. There are also **nested-call events** `tool/code-dispatch-start` / `tool/code-dispatch` (`data: { parentCallId, subCallId, name, arguments, rootCallId, ... }`) consumed by the trajectory tool definition (see `childCall`/`childResult`, `client.js` lines 902–937).

Additionally, each matched event carries an optional wire view (`ConversationEventInput`, `contract/conversation.d.ts` lines 4–7): `{ event: SessionEvent; view: ToolEventView | undefined }` where `match.view?.for === "call" | "result"` and `match.view.view` is the host-computed render intent (`ToolCallView`/`ToolResultView` from `@deepseek-ai/dsh-api-remotes/client`) — null = generic JSON card.

---

## 3. `dsh-client-runtime` — services, sessions, scope tree, events flow

Files:
- `dsh-client-runtime/lib/client.js` (bundled; quoted lines)
- `dsh-client-runtime/lib/types/client/index.d.ts` (the `declare module '@deepseek-ai/cordis' { interface Context {...} }` merge)
- `dsh-client-runtime/lib/types/client/contract/sessions.d.ts` (`ISessions`)
- `dsh-client-runtime/lib/types/client/contract/session.d.ts` (`SessionFace`)
- `dsh-client-runtime/lib/types/client/sessions/service.d.ts` (`SessionRuntime`, `SessionBinding`, `SessionSummary`, `SessionListState`)
- `dsh-client-runtime/lib/types/client/sessions/session.d.ts` (`Session`)
- `dsh-client-runtime/lib/types/client/sessions/conversation.d.ts` (`ConversationSnapshot`, `ToolResultNode`, …)
- `dsh-client-runtime/lib/types/client/contract/conversation.d.ts` (Definitions/Views contracts)
- `dsh-client-runtime/lib/types/client/sessions/conversation-assembler.d.ts` (`ConversationNodeAssembler`)
- `dsh-client-runtime/lib/types/client/contract/store.d.ts` (`ObservableSnapshot`, `SnapshotStore`, `createSnapshotStore`)
- `dsh-client-runtime/lib/types/client/slots.d.ts` (`SlotRegistry`)

### 3.1 Services available on the client `ctx` (verbatim merge, `lib/types/client/index.d.ts` lines 92–118)

```ts
declare module '@deepseek-ai/cordis' {
    interface Events {
        'slots/changed'(key: string): void;
        'connection/reset'(): void;
    }
    interface Context {
        slots: import('./slots.ts').SlotRegistry;
        /** Event-to-business-Context Definition registry. */
        conversationEvents: import('./conversation/event-registry.ts').ConversationEventRegistry;
        /** Per-target Conversation snapshot builder registry. */
        conversationViews: import('./conversation/view-registry.ts').ConversationViewRegistry;
        /** The outward face only; the concrete service stays inside the runtime. */
        sessions: import('./contract/sessions.ts').ISessions;
        /** The outward face only; the concrete service stays inside the runtime. */
        workspaces: import('./contract/workspaces.ts').IWorkspaces;
    }
}
```

Plus (from other packages' merges): `locale: LocaleRuntime` (dsh-client-locale), `modules: ClientModuleLoader` (dsh-client-modules), `conversation: IConversation` (ui-conversation `ConversationController`), `layout`, `settingsScope`, `typert`, `remote`, `connection`, `web`, `chatFileMentions` (optional), … The runtime's own inject list (`lib/client.js` lines 10462–10467):

```js
const inject = [
    "connection",
    "typert",
    "remote",
    "remote.commands"
];
```

and `apply` (lines 10471–10504) provides `slots`, `sessions`, `workspaces` and the two conversation registries:

```js
function apply(ctx) {
    ctx.plugin(SlotRegistry);
    const conversation = {
        events: new ConversationEventRegistry(ctx),
        views: new ConversationViewRegistry(ctx)
    };
    const connection = ctx.get("connection");
    const sessions = new SessionRuntime(ctx, connection.api, ctx.remote, conversation);
    ctx.typert.contexts.registerClient("agent", { identity: (candidate) => sessions.scopeOf(candidate) });
    const workspaces = new WorkspaceRuntime(ctx, connection.api, sessions);
    ...
    const loop = connection.start({
        onMuxEnvelope: (envelope) => { sessions.handleMuxEnvelope(envelope); },
        onHostEnvelope: (envelope) => { sessions.handleHostEnvelope(envelope); workspaces.handleHostEnvelope(envelope); ... },
        onConnected: () => { sessions.handleConnected(); workspaces.handleConnected(); ctx.emit("connection/reset"); },
        onStateChange: (state) => { if (state === "reconnecting") sessions.handleDisconnected(); }
    });
    ...
}
```

### 3.2 The sessions service face (`ISessions`, verbatim `contract/sessions.d.ts` lines 20–127, key members)

```ts
export interface ISessions {
    readonly list: ObservableSnapshot<SessionListState>;        // rows + `current` id
    readonly currentProvideInfo: HostObservable<SessionMaybeProvideInfo>;
    readonly searchResultLimit: number;
    open(id: SessionId): void;
    openSubagent(address: SubagentAddress): void;
    subagentAddress(id: SessionId): SubagentAddress | undefined;
    setSubagentCatalogOpen(parentSessionId: SessionId, open: boolean): void;
    refreshSubagents(parentSessionId: SessionId): Promise<void>;
    noteAgentPreset(sessionId: SessionId, agentPreset: string): void;
    clear(): void;
    search(query: string, signal: AbortSignal): Promise<RpcResult<{ items: SessionSearchResultItem[]; hasMore: boolean }>>;
    fork(opts: { sessionId: SessionId; atSeq?: number; increaseTitle?: boolean }): Promise<SessionId>;
    provide(descriptor: SessionProvideDescriptor): () => void;
    scope(id: SessionId): AgentContext | undefined;
    scopeOf(ctx: Context): SessionId | undefined;
    sessionOf(ctx: Context): SessionFace | undefined;
    binding(id: SessionId): SessionBinding | undefined;
}
```

How a plugin gets the current session: `ctx.sessions.binding(sessionId)` (in slot inject factories, where `sessionId` is the framework-provided current id) → `SessionBinding` (verbatim, `sessions/service.d.ts` lines 108–114):

```ts
export interface SessionBinding {
    readonly sessionId: SessionId;
    /** The outward session face only — feature code never sees the concrete class. */
    readonly session: SessionFace;
    readonly ctx: AgentContext;
}
```

`SessionFace` (verbatim, `contract/session.d.ts` lines 26–96) = `ISession & ObservableSnapshot<ConversationSnapshot>` — the read side is the snapshot itself:

```ts
export type SessionFace = ISession & ObservableSnapshot<ConversationSnapshot>;
```

`ISession` members: `sessionId`, `projections`, `prompt(content, mode)`, `readAttachment`, `updateQueue`, `cancel()`, `rename(title)`, `loadOlder(): Promise<void>`, `command(line)`. The concrete `Session` adds `getSnapshot(): ConversationSnapshot` and `subscribe(listener)` (sessions/session.d.ts lines 202–207).

### 3.3 The scope tree / object layer

`SessionRuntime` (sessions/service.d.ts) doc-comment (lines 1–16): "root sessions service — list snapshot store, Agent scope tree (mintScope pattern…one scope per session, agent id === session id), stable SessionBinding cache…". A scope is minted lazily per session (agent id = session id, registered with typert as `'agent'`), the window opens when the session is **staged** (`list.current`), and the staged scope survives frozen across removals until the stage moves. Public resolution verbs: `scope(id)`, `scopeOf(ctx)`, `sessionOf(ctx)`, `binding(id)` (all pure/resolution-only, render-safe).

### 3.4 Events flow

1. Connection stream (`dsh-client-connection`) delivers mux/host envelopes → `SessionRuntime.handleMuxEnvelope` / `handleHostEnvelope` → per-`Session` object (`Session.handleMuxEnvelope`).
2. `Session` keeps a contiguous raw window (`events` = `SessionEvent[]`, parallel `views` = wire views by index), pages history via `open()`/`loadOlder()`/`resync()`, and buffers live events during stitching.
3. Each `Session` owns a `ConversationNodeAssembler` (constructed with the registry pair). It matches every window event against registered Definitions (`match` → identity+role), drives `start`/`update`, and materializes view snapshots through registered `ConversationViewDefinition.create()` builders; publication cadence is `'none' | 'animation-frame' | 'immediate'` (`ConversationPublication`).
4. `Session.buildSnapshot()` assembles the immutable `ConversationSnapshot` (which carries `views` — the `ConversationViewSnapshotStore` — plus `chat`, `nodes`, `runningCalls`, `openState`, `hasMore`, `loadingOlder`, `blank`, `composerPhase`, …).
5. React subscribes through `useSession` (a `SnapshotSelectorHook<ConversationSnapshot>` bound to the session's `getSnapshot`/`subscribe`), provided per-session by the slots renderer via `sessions.provideInfo` (the runtime contributes the first provider entry `'session'` → `useSession`, per `dsh-client-ui-slots/lib/types/renderer.d.ts` lines 60–88).

How a client plugin registers a listener: there is **no public raw event-stream API for client plugins**. The supported hooks are (a) `ctx.conversationEvents.register(definition)` — the engine's event-to-state machine (this is the "listener" pattern, and replay/live are unified); (b) `ctx.conversationViews.register(viewDefinition)` — per-session snapshot builders; (c) `useSession(selector)` in components; (d) `sessions.provide({hooks, props, resolve})` to extend the standard props kit; (e) Agent-scoped cordis events inside a scope fiber (via `ctx.sessions.scope(id)` — but the assembled-conversation path is the designed one).

`ConversationNodeAssembler` API (verbatim, conversation-assembler.d.ts lines 37–74): `replaceWindow(entries, hasMore)`, `append(input)`, `prepend(entries, hasMore)`, `rebuildRegistry()`, `flush()`, `snapshot(target)`, `get(target)`.

### 3.5 The Definition / View contracts (verbatim, `contract/conversation.d.ts`)

`ConversationNodeDefinition` (lines 150–200):

```ts
export interface ConversationNodeDefinition<State = unknown> {
    readonly kind: string;
    /** Sole view target owned by this Definition; omitted for state-only Contexts. */
    readonly target?: string;
    match(event: SessionEvent): ConversationMatchResult | null;   // { id: string; role: 'start' | 'update' }
    start(context: ConversationNodeContext<State>, match: ConversationMatch, reader: ConversationContextReader): State;
    update(context: ConversationNodeContext<State> & { readonly state: State }, match: ConversationMatch): State;
    publication?(match: ConversationMatch): ConversationPublication;   // 'none' | 'animation-frame' | 'immediate'
    buildLocationData?(context: ConversationNodeContext<State>, scope: ConversationLocationDataScope): ConversationLocationData | null;
    buildViewNode?(context: ConversationNodeContext<State>): ConversationViewNode | null;
}
```

Supporting types (same file): `ConversationMatch = ConversationEventInput & { role; location: ConversationLocation }`; `ConversationEventInput = { event: SessionEvent; view: ToolEventView | undefined }`; `ConversationNodeContext = { key, kind, id, matches, start, state, current }`; `ConversationViewNode = { key, kind, id, target, data }` (trajectory wraps with `anchorSeq` + `location` via `trajectoryNode`).

`ConversationViewDefinition` + builder (lines 206–233):

```ts
export interface ConversationViewBuilder<Node extends ConversationViewNode = ConversationViewNode, Snapshot = unknown> {
    readonly empty: Snapshot;
    replace(input: { readonly nodes: readonly Node[]; readonly timeline: ConversationTimelineSnapshot; }): Snapshot;
    apply(input: { readonly upserts: readonly Node[]; readonly timeline: ConversationTimelineSnapshot; }): Snapshot;
}
export interface ConversationViewDefinition<Node extends ConversationViewNode = ConversationViewNode, Snapshot = unknown> {
    readonly target: string;
    /** @returns a new Session-owned incremental builder. */
    create(): ConversationViewBuilder<Node, Snapshot>;
}
```

`ConversationSnapshot` (verbatim, `sessions/conversation.d.ts` lines 367–417, key fields):

```ts
export interface ConversationSnapshot {
    sessionId: SessionId;
    views: ConversationViewSnapshotStore;       // .get<T>(target): ConversationViewSnapshotMap[T] | undefined
    chat: ChatSnapshot;
    nodes: readonly ConversationNode[];
    turnTimings: ReadonlyMap<number, { startTime: number; endTime?: number }>;
    turnEnds: ReadonlyMap<number, number>;
    partial: PartialAssistant | null;
    runningCalls: readonly RunningToolCall[];
    pending: readonly PendingInteraction[];
    queue: readonly QueuedMessage[];
    running: boolean;
    subagent: { address: SubagentAddress; parentAvailable: boolean } | null;
    composerPhase: ComposerPhase;
    removed: boolean;
    openState: OpenState;                        // 'cold' | 'loading' | 'open' | 'error'
    openError: RpcError | null;
    hasMore: boolean;
    loadingOlder: boolean;
    promptError: PromptError | null;
    blank: boolean;
    lastAgentError: string | null;
}
```

The standard hook types (verbatim, `lib/types/client/index.d.ts` lines 62–91): `export type UseConversationSession = SnapshotSelectorHook<ConversationSnapshot>;` and the merge into ui-slots:

```ts
declare module '@deepseek-ai/dsh-client-ui-slots' {
    interface SessionStandardProps {
        useSession: SnapshotSelectorHook<ConversationSnapshot>;
        sessionId: SessionId;
        useProjection: UseProjection;
    }
    interface SessionMaybeStandardProps {
        useSession: MaybeSnapshotSelectorHook<ConversationSnapshot>;
        sessionId: SessionId | undefined;
        useProjection: UseProjection;
    }
    interface GlobalStandardProps {
        useSessions: SnapshotSelectorHook<SessionListState>;
        useWorkspaces: SnapshotSelectorHook<WorkspaceListState>;
    }
}
```

`SnapshotSelectorHook` comes from `dsh-client-ui-slots/lib/types/store.d.ts` (selector over `ObservableSnapshot` with shallow-equality memo). `createSnapshotStore(init, { flush?: 'raf'|'sync', persist?: { name } })` is exported by the runtime (`contract/store.d.ts` lines 42–47) — trajectory uses it for its persisted `duration` store.

---

## 4. `dsh-client-ui-slots` — slot registration API (brief)

Files: `dsh-client-ui-slots/lib/types/index.d.ts`, `renderer.d.ts`, `store.d.ts`; runtime wrapper `dsh-client-runtime/lib/types/client/slots.d.ts`.

- **Declaration**: packages augment `SlotMap` (and `LocaleNamespaceMap`) via `declare module '@deepseek-ai/dsh-client-ui-slots'`. Entries: `{ kind: 'single'|'list'|'keyed'|'chain'; scope: 'root'|'session-maybe'|'session'; owner?; keyProps?; hookContext?; inject? }`.
- **Registration**: `ctx.slots.register(options, component)` — options = `{ name, children?, store?, locale?, inject?, registrant? }` + kind fields (`id`/`order`/`label`/`priority` for list; `key`/`priority` for keyed; `select`/`priority` for chain). Returns a disposer. Registration is routed into the caller's fiber via the service proxy (so plugin unload removes it).
- **Deferred registration into another package's slot**: `ctx.slots.inject(key, callback)` — runs the callback when (or if already) the slot is declared; used by trajectory for `conversation.view`. Its lifetime rides the caller's fiber.
- **Rendering**: only the declaring entry may render its children via the `renderSlot(key, owner, opts)` prop; list slots support `{ only: <id> }`; chain slots use `renderSlotChain`. `entries(key)` / `entriesOfSlot(key)` / `subscribe(key)` / `getVersion(key)` / `spec(key)` are the read side. The renderer and locale face are installed once via `ctx.slots.install(renderer)` / `ctx.slots.installLocale(face)`.
- Component props compose as `PropsRuntime & PropsRenderSlots & PropsStore & InjectFace & MatchedShare & PropsLocale` (the "four-share intersection"). `inject.hooks` entries become `use<Name>` selector hooks on the component; other inject members pass verbatim.
- Existing usage examples: trajectory → `conversation.view` (list, `id:"trajectory"`, `order:10`); chat → `conversation.view` (`id:"chat"`, `order:0`); ui-conversation itself → `conversation.session`, `conversation.composer.bar`, `details`, etc.

For a Shell tab, the shell body is your own component; if you need a hole for per-command renderers you would declare a child slot under your entry (`children: { "conversation.chat.commandview"-style key: {...} }`) — declaring is claiming, so a child slot is only renderable by your component.

---

## 5. `dsh-client-locale` & `dsh-client-ui-theme` (brief)

### 5.1 Locale (`dsh-client-locale/lib/types/client/index.d.ts`, `lib/client.js` lines 1171–1194)

- Service: `ctx.locale: LocaleRuntime`, provided by the plugin's `apply` via `ctx.provide("locale", locale)` and `ctx.slots.installLocale(locale)`.
- API:
  - `ctx.locale.register(ns, { zh, en })` — register a full dictionary per namespace (typed against `LocaleNamespaceMap`); returns a disposer. Trajectory wraps it in `ctx.effect(...)`.
  - `ctx.locale.bind(ns): TranslateNS<N>` — namespace-bound `t(key, params?)`; stable identity per namespace.
  - `getLocale()`, `setLocale(id)`, `subscribe(fn)`, `getSnapshot()`.
- In slots: declaring `locale: <ns>` in a registration synthesizes the typed `t` prop on the component (`PropsLocale`). Lookup chain: ns-active → ns-zh → `common` → raw key.
- Events: `'locale/change'(snapshot)` (active switch only; registration bumps the revision without emitting).
- `t` signature (ui-slots): `type Translate<K extends string = string> = (key: K, params?: Record<string, unknown>) => string;` with `{name}` template placeholders.

### 5.2 Theme (`dsh-client-ui-theme`)

- Host half registers the durable theme preference (`THEME_SETTINGS_NAMESPACE`, `THEME_PREFERENCES`, `DEFAULT_PREFERENCE`); the client carries the design-token CSS (`lib/styles/base.css`, `design-platform.css`, `scrollbar.css`, `shiki.css`, `gradient-shadow-text.css`).
- Tokens: CSS custom properties, light + dark `:root` blocks in `design-platform.css`:
  - `--dsw-alias-bg-base`, `--dsw-alias-bg-layer-1/2/3`, `--dsw-alias-bg-overlay`, `--dsw-alias-bg-mask-*`
  - `--dsw-alias-border-l1..l4`, `--dsw-alias-border-inverted*`
  - `--dsw-alias-label-primary`, `--dsw-alias-label-secondary`, `--dsw-alias-label-tertiary`, `--dsw-alias-label-dimmed`, `--dsw-alias-label-caption`
  - `--dsw-alias-state-error-primary/secondary`, `--dsw-alias-state-success-primary/secondary/tertiary`, `--dsw-alias-state-warn-*`, `--dsw-alias-state-business-primary/tertiary`
  - `--dsw-alias-interactive-bg-hover`, `--dsw-alias-interactive-bg-active`, `--dsw-alias-interactive-bg-hover-solid`, `--dsw-alias-interactive-bg-hover-accent`
  - `--dsw-alias-markdown-code-block`, `--dsw-alias-markdown-inline-code`, `--dsw-alias-markdown-placeholder`, `--dsw-alias-markdown-tag`
  - `--dsw-alias-button-primary-fill`, `--dsw-alias-button-primary-hover`, `--dsw-alias-brand-primary`, `--dsw-alias-toast-bg`, `--dsw-alias-tooltip-bg`, `--dsw-alias-scrollbar-*`
  - Fonts: `--ds-font-family-code: 'SF Mono','JetBrains Mono','Fira Code',Consolas,...` (base.css line 9); motion: `--ds-ease-in-out`, `--ds-transition-duration`, `--ds-transition-duration-fast`, `--ds-transition-duration-slow`.
- Usage in compiled plugin CSS (observed in ui-conversation's CSS): `var(--dsw-alias-border-l2)`, `var(--dsw-alias-bg-base)`, `var(--dsw-alias-label-primary)`, `var(--dsw-alias-label-secondary)`, `var(--dsw-alias-label-tertiary)`, `var(--dsw-alias-state-error-primary)`, `var(--dsw-alias-markdown-code-block)`, `var(--ds-font-family-code)`.

---

## 6. `dsh-client-modules` — how client plugin packages are discovered and loaded

Files: `dsh-client-modules/lib/index.js` (host half), `dsh-client-modules/lib/client.js` (browser half), `dsh-client-modules/lib/types/client/manifest.d.ts`, `system.d.ts`, `index.d.ts`; shell kernel `dsh-client-web/lib/types/boot.d.ts`; glue `dsh-web-app/lib/index.js`, `dsh-web-app/lib/startup.js`.

### 6.1 Discovery mechanism (host side) — NOT a manifest, a package.json scan

`ClientModuleRegistry` (`lib/index.js`, a `Service` named `clientModules`) — no full-rescan: it subscribes to every cordis `internal/plugin` emission (fiber constructed/disposed) and marks the fiber's entry name dirty; a microtask flush reconciles dirty names against the live loader entries (`processOne`, lines 281–297). For each qualified entry it resolves the package's `package.json` via `require.resolve("<name>/package.json")` relative to `ctx.baseUrl` and:

1. Parses `pkg.dsh.client` (must be an object; `platform` must be a string — non-"web" or missing ⇒ not a client package, cached negative verdict; `inject` must be a string array; `immediately` must be a boolean; `parseDshClient`, lines 61–73).
2. Resolves `pkg.exports["./client"]` (string or `{default}` form; `clientExportOf`, lines 75–85).
3. Hashes the built bundle file (`sha1` → 12-hex `rev`) and builds the graph row (`graphRow`, lines 91–99): `{ id, url: "/plugins/<id>/client.js?rev=<rev>", rev, inject?, immediately? }`.
4. Serves `/plugins/<id>/client.js` (+ `.map`) through `webServer.register({kind:"prefix", path:"/plugins", ...})` (lines 313–344).
5. Taps the index render to inject the boot graph as the first `<head>` script: `<script>window.__DSH_BOOT__ = {rev, entries}<\u002fscript>` (`injectBootManifest`, lines 108–113).

So the "module table" is: **host Loader entries (cordis composition) → package.json `dsh.client` scan → `window.__DSH_BOOT__` graph → browser `ClientModuleSystem`**. `dsh.client.inject` is informational graph metadata; the authoritative inject edges are the runtime `inject` arrays inside each bundle and reach fibers through entry creation. `dsh.client.immediately` marks the stage-one prefetch tier.

### 6.2 Browser loading (browser half, `lib/client.js`)

- The **shell kernel** (built into `dsh-web-frontend` dist; typed by `dsh-client-web/lib/types/boot.d.ts` — `AppWebEntry`) runs before cordis: `parseBootManifest(window.__DSH_BOOT__)` → builds `ClientModuleSystem` (installs `window.__ModuleLoader__.load({id, factory})`, `window.__DSH_MODULES__`), then mounts the Loader, injects the `internal` contract, creates graph entries (fiber/inject waiting), prefetches the `immediately` tier, and sweeps for failed entries.
- Each plugin bundle is a classic script that calls `window.__ModuleLoader__.load({ id: "<pkg>", factory: (require) => {...} })` — lazy CJS: script execution only registers the factory; module body side effects (including CSS injection) run at first import/require (materialization), memoized in `loadCache`. The synchronous `require` resolves: seed words → shell statics (`registerStatic`) → memoized records → registered factories (recursive materialization). Resolution order for `import`: seed → memoized → static → registered factory → graph row (fetch + materialize) → throw.
- The `./client` wrapper plugin (`apply`, lines 246–250) enrolls the kernel instance: `ctx.reflect.provide("modules", globalThis.__DSH_MODULES__)`.

### 6.3 `dsh.client` metadata meaning (summary)

```jsonc
"dsh": { "client": { "platform": "web",        // required; non-"web" ⇒ package skipped
                      "inject": ["..."],        // optional; informational graph edges (bundle deps)
                      "immediately": true } }   // optional; stage-one prefetch (factory registration only)
```

### 6.4 Shell bootstrap & where the module table is assembled (brief)

- `dsh-web-app` (host plugin `web-app`) resolves the built dist (`require.resolve("@deepseek-ai/dsh-web-frontend/dist/index.html")`), mounts `dsh-host-frontend-static` over it, registers the web-surface system-prompt section and `DSH_WEB_URL` shell env var, and prints the URL. `dsh-web-app/lib/startup.js` parses `--host/--port/--trusted-host`.
- `dsh-web` (`lib/index.js`) is the **web search/fetch capability seam** (`ctx.web`) — unrelated to page bootstrap; the actual client boot is: index.html → `__DSH_BOOT__` script → shell bundle (`dsh-client-web` `AppWebEntry.run()`) → `ClientModuleSystem` → cordis Loader entries → the composed client plugins (runtime → locale → slots/theme → ui-layout → ui-conversation → feature plugins in inject order).

---

## Recipe: a new "Shell" conversation-view plugin

### 7.1 package.json

```jsonc
{
  "name": "@deepseek-ai/dsh-client-ui-shell",          // any name; id must equal package name
  "version": "0.1.0-rc.6",
  "type": "module",
  "main": "lib/index.js",
  "types": "lib/types/index.d.ts",
  "exports": {
    ".":      { "types": "./lib/types/index.d.ts",      "default": "./lib/index.js" },
    "./client": { "types": "./lib/types/client/index.d.ts", "default": "./lib/client.js" }
  },
  "dsh": {
    "client": {
      "platform": "web",
      "inject": [
        "@deepseek-ai/dsh-client-locale",
        "@deepseek-ai/dsh-client-runtime",
        "@deepseek-ai/dsh-client-ui-conversation"
      ]
    }
  },
  "peerDependencies": {
    "react": "^18.2.0",
    "react-dom": "^18.2.0",
    "@deepseek-ai/dsh-client-runtime": "^0.1.0-rc.6",
    "@deepseek-ai/dsh-client-ui-conversation": "^0.1.0-rc.6",
    "@deepseek-ai/dsh-client-ui-slots": "^0.1.0-rc.6",
    "@deepseek-ai/dsh-client-locale": "^0.1.0-rc.6"
  }
}
```

The bundle (`lib/client.js`) must be built to the `window.__ModuleLoader__.load({ id, factory })` shape (tsdown/external-bundle); `lib/index.js` is the host/no-op half.

### 7.2 Client entry (`lib/client.js`) — inject + apply

```js
const inject = ["slots", "conversationEvents", "conversationViews", "sessions", "locale"];

function apply(ctx) {
  ctx.effect(() => ctx.locale.register("shell", { zh: {"view.shell": "Shell"}, en: {"view.shell": "Shell"} }),
    "ui-shell: dictionaries");
  const t = ctx.locale.bind("shell");

  // (a) view target: per-session snapshot builder
  ctx.conversationViews.register({ target: "shell", create: () => new ShellSnapshotBuilder() });

  // (b) event definitions: tool call/result lifecycle -> view nodes
  ctx.conversationEvents.register(shellToolDefinition);

  // (c) the tab: deferred registration into the conversation view ring
  ctx.slots.inject("conversation.view", () => ctx.slots.register({
    name: "conversation.view",
    id: "shell",
    order: 20,                        // after chat (0) and trajectory (10)
    locale: "shell",
    label: () => t("view.shell"),
    inject: (sessionId) => ({ /* per-session business face, e.g. loadOlder */ })
  }, ShellView));
}
```

### 7.3 Minimal tool Definition (parse the two events)

```js
const shellToolDefinition = {
  kind: "shell-tool-call",
  target: "shell",
  match: (event) => {
    if (event.type === "tool/call")  return { id: String(event.data.callId), role: "start" };
    if (event.type === "tool/result") return { id: String(event.data.message.source.callId), role: "update" };
    return null;
  },
  start: (_ctx, match) => {
    const e = match.event.data;
    return { callId: String(e.callId), name: e.name, argsRaw: e.arguments,   // parse argsRaw for the command
             turn: e.turn, step: e.step, startSeq: match.event.seq, startTime: match.event.time,
             result: null };
  },
  update: (state, match) => {
    if (match.event.type !== "tool/result") return state;
    const msg = match.event.data.message;
    const block = msg.content[0];
    return { ...state, result: { seq: match.event.seq, time: match.event.time,
             content: block?.content ?? [], isError: block?.isError === true,
             error: match.event.data.error, meta: match.event.data.meta } };
  },
  buildViewNode: (context) => context.state === undefined ? null : ({
    key: context.key, kind: context.kind, id: context.id, target: "shell",
    anchorSeq: context.state.startSeq, location: context.start?.location ?? { kind: "unresolved" },
    data: context.state
  })
};
```

### 7.4 View builder + component

```js
class ShellSnapshotBuilder {
  empty = { records: [], running: [] };
  replace(input) { this.records = [...input.nodes].sort((a,b) => a.anchorSeq - b.anchorSeq); return this.snapshot(); }
  apply(input)   { /* upsert by node.key; keep anchorSeq order */ return this.snapshot(); }
  snapshot() { return { records: this.records, running: this.records.filter(r => r.data.result === null) }; }
}
```

Component (session-scope slot standard kit): `function ShellView({ useSession, sessionId, useProjection, t })` — read `const shell = useSession((s) => s.views.get("shell"))` and render the terminal transcript. React 18 + `var(--dsw-alias-*)` tokens + `var(--ds-font-family-code)` for the terminal.

### 7.5 Tool-call/tool-result fields the Shell tab MUST parse

`tool/call` (`event.data`): `callId: CallId`, `name: string`, `arguments: string` (raw JSON — e.g. `{"command":"...","workdir":"..."}` for pwsh/bash; parse yourself), `turn: number`, `step: number`; envelope: `event.seq`, `event.time` (ms).

`tool/result` (`event.data`): `message: { id, role:'user', content: [ToolResultBlock], source: { kind:'tool', callId } }` where `ToolResultBlock = { type:'tool-result', toolCallId, content: ContentBlock[], isError? }` and `ContentBlock` text entries are `{ type:'text', text }` (this is where stdout/stderr/exit-code text lives — there are NO dedicated stdout/stderr/exitCode wire fields); `error?: { name, code }`; `meta?: JsonValue`; plus `event.seq`, `event.time`. Pair by `event.data.message.source.callId` == the call's `callId`.

Optional extras: `match.view?.for === "call"|"result"` → `match.view.view` (host render intent), and nested subcalls via `tool/code-dispatch-start` / `tool/code-dispatch` (`data.parentCallId`, `data.subCallId`, `data.name`, `data.arguments`, `data.rootCallId`).

### 7.6 Current session id

- Inside the view component: the framework standard prop `sessionId` (session-scope slots always receive it).
- In the inject factory / apply scope: `ctx.sessions.binding(sessionId)?.session` (throws if absent), `ctx.sessions.list.getSnapshot().current`, `ctx.sessions.scopeOf(ctx)` inside an agent-scoped context, or `ctx.sessions.sessionOf(ctx)`.
- History paging: `session.loadOlder()` + re-read `session.getSnapshot().views.get("shell")` (compare reference for "did it change" like trajectory does).

### 7.7 Live vs replay for the Shell tab

Do not branch on "live" vs "replay" — the engine feeds both through the same Definitions and the view builder's `replace` (window replaced: initial open/resync/older-page) vs `apply` (live tail upserts). Keep your state machine per `callId`, emit immutable records, sort by `anchorSeq`/`seq`.
