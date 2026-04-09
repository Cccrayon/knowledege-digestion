# AI Analysis Prompt — Analysis Prompt Documentation

## Purpose

This reference documents the AI analysis prompt used in L2 (Digest phase).

## How the Agent Uses This

1. The agent reads `prompts/analyze-content.md`
2. Substitutes `{platform}`, `{title}`, `{url}`, `{content}` placeholders
3. Applies the prompt to generate structured output
4. Uses the output to populate both IM message and Obsidian file

## Customization

Users can override by creating `~/.knowledge-digestion/prompts/analyze-content.md`.
The agent checks user override first, then falls back to central.

## Output Format

The prompt instructs the AI to output:
- Core insights (max 3, each ≤30 chars)
- Key points (max 5, each ≤50 chars)
- Metadata tags (domain, form, intent, depth)
- Obsidian filename