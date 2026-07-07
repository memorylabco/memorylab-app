import React from 'react';
import { Box, Typography, Divider } from '@mui/material';

export const meta = {
  href: '/docs/ai-companion',
  section: 'Tools',
  order: 3,
  label: 'AI Companion',
  description: 'Chat with an AI that knows your notes, can quiz you, and can make changes to your library on your behalf.',
};

const AIAssistantDoc = () => (
  <Box component="article" sx={{ maxWidth: 720 }}>
    <Typography variant="h1" gutterBottom>
      AI Companion
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      The AI Assistant is a chat interface that understands your notes. Ask it to explain a concept,
      quiz you on a topic, or help you fill gaps in your knowledge.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Starting a conversation
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Open the AI Assistant from the sidebar. Type your question in the chat input and press Enter
      to send. Each conversation starts a new thread, and your threads are saved so you can come
      back to them later.
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      The assistant can also be opened from a note, which automatically adds that note as context
      for your first message.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Adding notes as context
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      Type <strong>@</strong> in the chat input to search your library and attach specific notes,
      pages, or topics to your message. The assistant uses the attached content to give you more
      focused, relevant answers.
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      For example, type <em>@Vocabulary</em> to attach your Vocabulary notes, then ask
      "Can you quiz me on these?" to get a quiz based on exactly that material.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      What you can ask
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1.5 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Explain a concept</strong> - ask the assistant to break down something you're
        struggling with, using your own notes as a starting point.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Quiz me</strong> - the assistant generates multiple-choice questions from your
        notes and gives you instant feedback on each answer.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Find connections</strong> - ask how two topics relate, or what you might be
        missing between concepts you've captured.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Summarise or expand</strong> - ask for a summary of a topic, or ask it to go
        deeper on a specific point in your notes.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Saving note drafts
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      When the assistant generates content worth keeping, it may offer a note draft inline in the
      conversation. You can edit the title and content directly in the draft card, then click
      <strong> Save</strong> to add it to your library. Click <strong>Dismiss</strong> to discard it.
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
      Saved drafts enter your spaced repetition schedule automatically, just like any other note.
    </Typography>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Reviewing proposed changes
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
      When you ask the assistant to make changes to your library, such as creating, updating, or
      deleting notes, it will show you a summary of what it plans to do before taking any action.
      You stay in control at every step.
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, mb: 4, '& li': { mb: 1.5 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Apply</strong> - confirms the change and the assistant carries it out.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        <strong>Dismiss</strong> - cancels the change. Nothing in your library is modified.
      </Typography>
    </Box>

    <Divider sx={{ mb: 4 }} />

    <Typography variant="h2" gutterBottom>
      Tips
    </Typography>
    <Box component="ul" sx={{ pl: 2.5, '& li': { mb: 1 } }}>
      <Typography component="li" variant="body1" color="text.secondary">
        Be specific. "Explain photosynthesis using @Biology notes" gives better results than
        a broad question with no context.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        After a quiz, rate any notes you struggled with as Hard in your revision session so
        they come back sooner.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Use the assistant to turn a long explanation into a concise note draft, then save it
        directly to your library.
      </Typography>
      <Typography component="li" variant="body1" color="text.secondary">
        Your conversation history is saved. You can return to a previous thread to pick up
        where you left off.
      </Typography>
    </Box>
  </Box>
);

export default AIAssistantDoc;
