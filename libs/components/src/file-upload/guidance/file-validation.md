## File type and size

### `accept`

A comma-separated list of MIME types and/or extensions that filters the browser's file picker.

| Example value            | Allows                 |
| ------------------------ | ---------------------- |
| `"image/*"`              | Any image              |
| `".pdf,.doc,.docx"`      | PDF and Word documents |
| `"audio/mpeg,audio/wav"` | Specific audio formats |
| `"image/*,.pdf"`         | Images and PDFs        |

`accept` is only a hint: users can still pick other file types. Always validate file types on the
server before processing.

### `maxFileSize`

On `bit-file-dropzone`, `maxFileSize` (in MB) is shown as "Max. File Size: X MB". It isn't enforced.
Validate file sizes in your component or on the server before submitting.
