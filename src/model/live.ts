// Creates the live client only when the live entry point is loaded.
import { AiConnect } from '@tensorpass/aiconnect';

// Only visitors who sign in with OpenRouter get the model the site names. A visitor with a wallet, a
// TensorPass plan or a free answer gets that account's model.
export function liveClient() {
  return new AiConnect({
    siteKey: import.meta.env.VITE_TENSORPASS_SITE_KEY || undefined,
    openRouterModel: 'anthropic/claude-haiku-5.5',
  });
}
