// SDK connection state for the live version of the visitor site.
import { answeringState } from '@tensorpass/aiconnect';
import { AiConnectProvider, ConnectButton, useAiConnect } from '@tensorpass/aiconnect-react';
import '@tensorpass/aiconnect-react/styles.css';
import { liveClient } from '../model/live.ts';
import { FreeNote } from './FreeNote.tsx';
import { Site } from './Site.tsx';

const client = liveClient();

function ConnectedSite() {
  const { state, isPickerOpen, closePicker, webMessages } = useAiConnect();
  // Only a signed-out visitor, on a build with a site key and free answers left on, has any to be told about.
  const free = state.status === 'noWallet' ? state.free : undefined;
  return (
    <Site session={answeringState(state)?.session} connect={<ConnectButton />} pickerOpen={isPickerOpen}
      closePicker={closePicker}
      note={free && <FreeNote free={free} words={webMessages.free} connect={<ConnectButton />} />} />
  );
}

export function LiveSite() {
  return <AiConnectProvider client={client}><ConnectedSite /></AiConnectProvider>;
}
