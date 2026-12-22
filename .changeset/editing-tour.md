---
"@valbuild/ui": patch
---

The Studio's assistant can now show a one-minute tour of how editing works. When a new site's first version is ready, the chat offers it ("Want a 1-minute tour of how editing works?" with **Show me** / **Not now**), and when someone asks how the Studio works or how to publish, the assistant opens it, at the one step that answers them where that is enough. Six short steps, each pointing at the real thing on screen: clicking the page's own heading to edit it, the same content as fields, the proposal your changes are kept in, the assistant, Publish, and writing a page together. Next, Back, End tour and Esc all work, and you can ask the assistant something mid-tour and carry on.

Whether you finished the tour or said Not now is remembered on your account, so it is not offered again in every proposal. A project that turned the Studio tour off (`studio.tour` in settings) is not offered this one either.

When you ask the assistant to write something with you, like a new page or a big section, it now asks first whether to sketch it together in the Sketchpad: it writes a first draft, highlights the parts it wants your input on, and builds it when you press Build. Say **Just build it** and it builds straight away, and stops asking in that chat.
