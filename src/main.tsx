// Load only the model entry for this build.
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/big-shoulders';
import '@fontsource-variable/schibsted-grotesk';
import './styles.css';

const root = createRoot(document.getElementById('root')!);
if (import.meta.env.MODE === 'demo') {
  const [{ scriptedSession, scriptedLabel }, { Site }] = await Promise.all([
    import('./model/scripted.ts'),
    import('./ui/Site.tsx'),
  ]);
  root.render(<Site session={scriptedSession()} label={scriptedLabel} />);
} else {
  const { LiveSite } = await import('./ui/LiveSite.tsx');
  root.render(<LiveSite />);
}
