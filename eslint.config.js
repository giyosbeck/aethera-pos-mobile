// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

/** Colours live only in src/theme: a hex literal anywhere else is design-system drift. */
const NO_HEX = {
  selector: 'Literal[value=/^#[0-9a-fA-F]{3,8}$/]',
  message: 'Colours come from src/theme tokens.',
};

/** Only named token classes: no arbitrary Tailwind values like `p-[13px]` or `bg-[#fff]`. */
const NO_ARBITRARY = [
  { selector: 'JSXAttribute[name.name=/[cC]lassName$/] Literal[value=/\\[/]', message: 'Use a named token class, not an arbitrary value.' },
  { selector: 'JSXAttribute[name.name=/[cC]lassName$/] TemplateElement[value.raw=/\\[/]', message: 'Use a named token class, not an arbitrary value.' },
];

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'android/*', 'ios/*', 'coverage/*', '.expo/*'],
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      // Request and response bodies carry names and phone numbers: nothing is logged.
      'no-console': 'error',
    },
  },
  {
    files: ['src/components/**', 'src/data/**'],
    rules: { 'no-restricted-syntax': ['error', NO_HEX, ...NO_ARBITRARY] },
  },
  {
    // Screens are composed from design-system components only: no raw React Native views, no style props.
    files: ['src/app/**', 'src/screens/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react-native',
              importNames: [
                'View', 'Text', 'Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback',
                'ScrollView', 'TextInput', 'Image', 'StyleSheet', 'FlatList', 'SectionList', 'KeyboardAvoidingView',
              ],
              message: 'Screens use design-system components from src/components.',
            },
            { name: 'expo-image', message: 'Screens use design-system components from src/components.' },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        NO_HEX,
        ...NO_ARBITRARY,
        {
          selector: "JSXAttribute[name.name='style'][value.type='JSXExpressionContainer']",
          message: 'No style props in screens: use component props and tokens.',
        },
      ],
    },
  },
]);
