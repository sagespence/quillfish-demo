// How the page asks for the chat. A given text is a question sent for the visitor.
import type { MouseEvent } from 'react';

export type OpenChat = (event: MouseEvent<HTMLButtonElement>, text?: string) => void;
