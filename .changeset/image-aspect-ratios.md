---
"@valbuild/core": minor
"@valbuild/shared": minor
"@valbuild/react": minor
"@valbuild/next": minor
"@valbuild/tanstack": minor
"@valbuild/ui": minor
---

`s.image()` takes the aspect ratios your site shows an image at, so editors can see how it will be cropped before they publish:

```ts
s.image({
  aspectRatios: {
    hero: { ratio: "21:9", description: "Full width at the top of a page" },
    card: "4:3",
    social: { ratio: "1.91:1", minWidth: 1200 },
  },
});
```

- In the Studio, the image field shows a preview of every ratio, cropped around the focal point. Hover one to outline that crop on the focal point picker. A crop narrower than its `minWidth` is flagged, with a button to replace the image.
- Render one with `<ValImage src={page.image} ratio="hero" />`. It crops with `object-fit: cover` around the focal point, and the srcset and `width`/`height` follow the crop. The ratios are also on `image.aspectRatios` if you crop some other way.
- Fields that pick from a gallery can declare ratios too (`s.image(galleryVal, { aspectRatios })`). The gallery's entry inspector then shows each entry at every ratio it is used at.

Val never crops the file itself. One focal point serves every ratio.
