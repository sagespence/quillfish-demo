// Load the page's own TSX and render it to HTML. Vite compiles it in memory, with no browser and no open port.
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import type { FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import type { ChatState, Conversation } from '../src/chat/conversation.ts';
import type { ChatPanel } from '../src/ui/ChatPanel.tsx';

type Extra = Partial<Pick<Parameters<typeof ChatPanel>[0], 'session' | 'held'>>;

interface Source {
  load<Module>(path: string): Promise<Module>;
  render<Props extends object>(component: FunctionComponent<Props>, props: Props): string;
}

export async function withSource<Result>(use: (source: Source) => Promise<Result>): Promise<Result> {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    logLevel: 'error',
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  try {
    return await use({
      load: <Module>(path: string) => vite.ssrLoadModule(path) as Promise<Module>,
      render: (component, props) => renderToStaticMarkup(createElement(component, props)),
    });
  } finally {
    await vite.close();
  }
}

export async function renderPanel(chat: Conversation, state: ChatState, extra: Extra = {}): Promise<string> {
  return withSource(async ({ load, render }) => {
    const panel = await load<{ ChatPanel: typeof ChatPanel }>('/src/ui/ChatPanel.tsx');
    return render(panel.ChatPanel, { chat, state, pickerOpen: false, close() {}, ...extra });
  });
}
