import { Input, type InputProps } from '@/components/atoms/input';
import { Stack } from '@/components/primitives/box';
import { Text } from '@/components/primitives/text';
import { usePlain } from '@/theme/plain';

export type FieldProps = Omit<InputProps, 'accessibilityLabel' | 'placeholder'> & {
  label: string;
  /** Plain mode only: what a value looks like («90 123 45 67»). */
  example?: string;
};

/**
 * Tier 2: an input with its name. In plain mode the name stays above the field while someone types; elsewhere it is the
 * placeholder, as the forms always had it.
 */
export function Field({ label, example, ...input }: FieldProps) {
  const plain = usePlain();
  if (!plain) return <Input accessibilityLabel={label} placeholder={label} {...input} />;
  return (
    <Stack gap="xs">
      <Text variant="section" tone="muted">
        {label}
      </Text>
      <Input accessibilityLabel={label} placeholder={example} {...input} />
    </Stack>
  );
}
