// Renders every story once, so a change to a view or a fixture that breaks
// a story fails the tests, not just the Storybook page.

import { composeStories, setProjectAnnotations } from "@storybook/react-vite";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import preview from "../../../.storybook/preview";

setProjectAnnotations(preview);

type StoriesFile = Parameters<typeof composeStories>[0];
const files = import.meta.glob<StoriesFile>("./*.stories.tsx", {
  eager: true,
});

describe.each(Object.entries(files))("%s", (_file, stories) => {
  const composed: Record<string, ComponentType> = composeStories(stories);
  it.each(Object.entries(composed))("%s renders", (_name, Story) => {
    expect(renderToString(<Story />)).toContain("<main");
  });
});
