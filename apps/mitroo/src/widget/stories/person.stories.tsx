import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fixtures from "./fixtures";
import { Hosted } from "./host";

const meta = {
  title: "Person",
  component: Hosted,
} satisfies Meta<typeof Hosted>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Found: Story = {
  name: "Found",
  args: { view: { kind: "person", search: fixtures.personFound } },
};

export const InPart: Story = {
  name: "Checked in part",
  args: { view: { kind: "person", search: fixtures.personInPart } },
};

export const ShortName: Story = {
  name: "Short name, GEMI too slow",
  args: { view: { kind: "person", search: fixtures.personShortName } },
};

export const NotFound: Story = {
  name: "Nobody by that name",
  args: { view: { kind: "person", search: fixtures.personNotFound } },
};

export const Misspelled: Story = {
  name: "Misspelled surname",
  args: { view: { kind: "person", search: fixtures.personMisspelled } },
};
