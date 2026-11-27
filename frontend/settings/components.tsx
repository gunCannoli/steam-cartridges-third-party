// Shared building blocks of the settings panels (migration plan M8c). The spacing system and row kinds are the ones of
// enhanced-notifications (its settings/rows.tsx), the reference; the rules are in docs/plugins.md § Settings panel layout.
import { Children, useState } from "react";
import { DialogButton, Field, PanelSectionRow, SliderField, Toggle as SteamToggle } from "@steambrew/client";

/** Steam's settings-card background (a Field's own), measured live: rgb(35, 38, 46). */
export const CARD_BACKGROUND = "rgb(35, 38, 46)";

/**
 * Spacing system. A *block* is a group of options that read as one card: its rows touch (no gap). Blocks in a section
 * are `BLOCK_GAP` apart, set in one place (`Blocks`). Steam's TextField ends with `STEAM_TRAILING` of blank space of
 * its own; `ItemRow` cancels it (`trailing`) so a block's spacing never depends on its last control. SliderRow keeps
 * Steam's slider margin (see there).
 */
export const BLOCK_GAP = 22;
export const STEAM_TRAILING = 22;
/** Between stacked controls inside one custom card. */
export const CONTROL_GAP = 8;

const ITEM_ROW_STYLE: React.CSSProperties = {
    margin: "0",
    padding: "0",
};

export function ItemRow({ children, trailing }: { children: React.ReactNode; trailing?: boolean }) {
    return (
        <PanelSectionRow>
            <div style={trailing ? { ...ITEM_ROW_STYLE, marginBottom: -STEAM_TRAILING } : ITEM_ROW_STYLE}>{children}</div>
        </PanelSectionRow>
    );
}

/** The blocks of one section, `BLOCK_GAP` apart. Pass each block as one child (a fragment of rows). Padding, not margin: margins would collapse into Steam's own trailing margin. */
export function Blocks({ children }: { children: React.ReactNode }) {
    return (
        <>
            {Children.toArray(children).map((block, i) => (
                <div key={i} style={{ paddingTop: i === 0 ? 0 : BLOCK_GAP }}>
                    {block}
                </div>
            ))}
        </>
    );
}

export function ToggleRow({
    label,
    description,
    value,
    onChange,
    disabled,
}: {
    label: string;
    description?: string;
    value: boolean;
    onChange: (val: boolean) => void;
    disabled?: boolean;
}) {
    return (
        <ItemRow>
            <Field label={label} description={description} disabled={disabled}>
                <SteamToggle value={value} disabled={disabled} onChange={onChange} />
            </Field>
        </ItemRow>
    );
}

/** Steam's slider across the full row, the value shown with its suffix: enhanced-notifications' SliderRow, so both
 *  plugins draw sliders the same way (a toggle row, then its slider, in one block). The slider keeps its own 22 px
 *  bottom margin: as a section's last row that margin is the gap to the next section (measured live: cancelling it
 *  left 2 px). Followed by another block in the same section, it would double the block gap. */
export function SliderRow({
    label,
    value,
    min,
    max,
    step,
    suffix,
    resetValue,
    onChange,
    disabled,
}: {
    /** Left out when a Field row above already names the slider. */
    label?: string;
    value: number;
    min: number;
    max: number;
    step: number;
    suffix: string;
    resetValue: number;
    onChange: (val: number) => void;
    disabled?: boolean;
}) {
    return (
        <ItemRow>
            <SliderField
                label={label}
                layout="below"
                value={value}
                min={min}
                max={max}
                step={step}
                showValue
                valueSuffix={suffix}
                resetValue={resetValue}
                disabled={disabled}
                onChange={onChange}
            />
        </ItemRow>
    );
}

/** A number on the right of a row (Detected Games counts, matching steam-cartridges' Library Analytics). */
export function StatRow({
    label,
    value,
    warn,
    description,
    onClick,
}: {
    label: string;
    value: number | string;
    warn?: boolean;
    /** Where the count comes from (0.2.0: "reads the itch app's library on this PC"). */
    description?: string;
    onClick?: () => void;
}) {
    const [hover, setHover] = useState(false);
    const num = typeof value === "number" ? value : 0;
    return (
        <ItemRow>
            <Field label={label} description={description}>
                <span
                    role={onClick ? "button" : undefined}
                    onClick={onClick}
                    onMouseEnter={() => setHover(true)}
                    onMouseLeave={() => setHover(false)}
                    title={onClick ? "Click to view detected games" : undefined}
                    style={{
                        fontWeight: 700,
                        color: warn && num > 0 ? "#e5a00d" : hover && onClick ? "#ffffff" : undefined,
                        cursor: onClick ? "pointer" : undefined,
                        background: onClick && hover ? "rgba(255, 255, 255, 0.15)" : onClick ? "rgba(255, 255, 255, 0.07)" : undefined,
                        padding: onClick ? "3px 10px" : undefined,
                        borderRadius: onClick ? "4px" : undefined,
                        minWidth: onClick ? "28px" : undefined,
                        textAlign: "center",
                        display: "inline-block",
                        transition: "background 0.15s, color 0.15s",
                    }}
                >
                    {value}
                </span>
            </Field>
        </ItemRow>
    );
}

/** A row's small icon button (remove, edit, info). One fixed size, so different glyphs line up. */
export function IconButton({ onClick, title, children }: { onClick: () => void; title?: string; children: React.ReactNode }) {
    return (
        <DialogButton
            onClick={onClick}
            title={title}
            style={{ padding: 0, minWidth: 0, width: "40px", fontSize: "14px", lineHeight: "normal" }}
        >
            {children}
        </DialogButton>
    );
}

/** A button sized to its label (popup actions, ButtonRow). */
export const BUTTON_STYLE: React.CSSProperties = { padding: "0 16px", minWidth: 0, width: "auto" };

/** The last row of a popup: a status message on the left, its buttons on the right. A message ending in "..." is
 *  progress, one starting with "✓" success, anything else an error. */
export function ActionRow({ message, children }: { message?: string; children?: React.ReactNode }) {
    const color = !message
        ? undefined
        : message.startsWith("✓")
          ? "#a4d007"
          : message.endsWith("...")
            ? undefined
            : "#eb4b4b";
    return (
        <ItemRow>
            <Field label={message ? <span style={{ color, fontWeight: 400 }}>{message}</span> : undefined} bottomSeparator="none">
                {children && <div style={{ display: "flex", gap: CONTROL_GAP }}>{children}</div>}
            </Field>
        </ItemRow>
    );
}

/** "good" is Steam's primary blue (the colour of its own toggles), not green. */
const TONES = { good: "#1a9fff", bad: "#b3302f" } as const;

/** One row: label and description on the left, one button on the right (two columns, the most a row may have).
 *  `tone`: a blue ("good") or red ("bad") button for a state (an account: Synced, Expired). */
export function ButtonRow({
    label,
    description,
    buttonLabel,
    disabled,
    tone,
    onClick,
}: {
    label: string;
    description?: string;
    buttonLabel: string;
    disabled?: boolean;
    tone?: keyof typeof TONES;
    onClick: () => void;
}) {
    return (
        <ItemRow>
            <Field label={label} description={description} disabled={disabled}>
                <DialogButton disabled={disabled} onClick={onClick} style={tone ? { ...BUTTON_STYLE, background: TONES[tone], color: "#fff" } : BUTTON_STYLE}>
                    {buttonLabel}
                </DialogButton>
            </Field>
        </ItemRow>
    );
}

/** A control that needs room (a dropdown, a button): three rows, label, description, then the control across the full row. */
export function FullWidthRows({
    label,
    description,
    disabled,
    children,
}: {
    label: string;
    description?: string;
    disabled?: boolean;
    children: React.ReactNode;
}) {
    return (
        <>
            <ItemRow>
                <Field label={label} description={description} disabled={disabled} bottomSeparator="none" />
            </ItemRow>
            <ItemRow>
                <Field disabled={disabled} childrenContainerWidth="max">
                    {children}
                </Field>
            </ItemRow>
        </>
    );
}

const MDI_CLIPBOARD =
    "M20 3H16.8C16.4 1.8 15.3 1 14 1C12.7 1 11.6 1.8 11.2 3H8C6.9 3 6 3.9 6 5V17C6 18.1 6.9 19 8 19H20C21.1 19 22 18.1 22 17V5C22 3.9 21.1 3 20 3M14 3C14.6 3 15 3.5 15 4C15 4.5 14.5 5 14 5C13.5 5 13 4.5 13 4C13 3.5 13.4 3 14 3M16 14H9V12H16M19 10H9V8H19M4 21H18V23H4C2.9 23 2 22.1 2 21V7H4";
const MDI_CLIPBOARD_CHECK =
    "M4 7H2V21C2 22.1 2.9 23 4 23H18V21H4M20 3H16.8C16.4 1.8 15.3 1 14 1C12.7 1 11.6 1.8 11.2 3H8C6.9 3 6 3.9 6 5V17C6 18.1 6.9 19 8 19H20C21.1 19 22 18.1 22 17V5C22 3.9 21.1 3 20 3M14 3C14.6 3 15 3.5 15 4C15 4.5 14.5 5 14 5C13.5 5 13 4.5 13 4C13 3.5 13.4 3 14 3M12.3 15.1L9 11.8L10.4 10.4L12.3 12.3L17.6 7L19 8.4";

/** Copies to the clipboard: the async API when the window allows it, else a hidden textarea. */
export async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.cssText = "position:fixed;left:-10000px;top:0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        return ok;
    }
}

/** A code that copies itself when clicked: a clipboard icon that lights up on hover, becomes a check once copied, and is a clipboard again when the pointer leaves. */
export function CopyCode({ text }: { text: string }) {
    const [hover, setHover] = useState(false);
    const [copied, setCopied] = useState(false);
    return (
        <span
            role="button"
            title={copied ? "Copied" : "Copy the code"}
            onClick={async () => setCopied(await copyText(text))}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => {
                setHover(false);
                setCopied(false);
            }}
            style={{ display: "inline-flex", alignItems: "center", gap: "10px", cursor: "pointer", userSelect: "none" }}
        >
            <span style={{ fontFamily: "monospace", letterSpacing: "2px" }}>{text}</span>
            <svg
                viewBox="0 0 24 24"
                width="22"
                height="22"
                style={{ fill: copied ? "#59bf40" : hover ? "#ffffff" : "currentColor", opacity: hover || copied ? 1 : 0.55, transition: "opacity 0.15s, fill 0.15s" }}
            >
                <path d={copied ? MDI_CLIPBOARD_CHECK : MDI_CLIPBOARD} />
            </svg>
        </span>
    );
}
