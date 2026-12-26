/*
 * A fake of Cloudinary's Media Library widget, for this example without an
 * account: the same call, and a library in a frame over the whole window.
 */
window.cloudinary = {
  createMediaLibrary(options, handlers) {
    let frame = null;
    const hide = () => {
      if (frame === null) return;
      frame.remove();
      frame = null;
      window.removeEventListener("message", listen);
      if (handlers.hideHandler) handlers.hideHandler();
    };
    const listen = (event) => {
      if (frame === null || event.source !== frame.contentWindow) return;
      const { insert } = event.data;
      if (insert) handlers.insertHandler({ assets: insert, mlId: "demo" });
      hide();
    };
    return {
      show() {
        if (frame !== null) return;
        frame = document.createElement("iframe");
        frame.src = "/mock/cloudinary/library.html";
        frame.title = "Media library";
        frame.style.cssText =
          "position:fixed;inset:0;width:100%;height:100%;border:0;z-index:9999;background:#fff";
        document.body.append(frame);
        window.addEventListener("message", listen);
      },
      hide,
    };
  },
};
