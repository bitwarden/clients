## Content

### Labels and placeholders

- Write labels in 1–3 words, in sentence case, with no ending punctuation. This applies to
  checkbox, radio and switch labels too.
- A placeholder is optional. Make it a clear instruction ("Enter email") or an example of the
  expected format ("name@company.com", "MM/DD/YYYY"). It never replaces a label.
- Keep prefix and suffix text brief, to clarify the expected format or unit, such as `https://` for
  a URL. Don't repeat the label.
- Use prefix and suffix icons that are universally recognizable. Pair them with a label or
  placeholder if the meaning may not be clear.
- Label icon buttons in a field's prefix or suffix as "{Action} {field label}", e.g. "Copy
  username".

### Hints and errors

- Use a hint sparingly, only when the field needs more context to complete, and keep it short
  ("Maximum 50 characters"). For a checkbox, radio or switch, use one only when the choice has
  non-obvious effects or formatting requirements.
- When whether a field is required depends on another field, say so in the hint, e.g. "Billing
  email is required if owned by a business".
- Make errors specific and actionable. Instead of "Invalid input", say what went wrong and how to
  fix it: "Enter a valid email address". An error replaces the hint; that's handled by the
  component.
- End hints and errors with punctuation only when they're full sentences.
- Format read-only values clearly, and make them easy to copy if the user may need them.
