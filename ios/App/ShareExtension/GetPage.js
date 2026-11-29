// Runs INSIDE Safari, on the page being shared, when Dilla is picked in the
// share sheet (Info.plist: NSExtensionJavaScriptPreprocessingFile). It hands
// the share extension the recipe data from the page the user is looking at,
// so submit.mjs can read the recipe without fetching the page itself.
//
// Why: some recipe sites put a bot check in front of every page (Cloudflare's
// "Just a moment..."). The user's Safari has already passed it; our servers
// and proxies never will. Found 2026-11-29 on tastesbetterfromscratch.com.
//
// Only reads; changes nothing on the page. Everything is capped so a huge page
// can't bloat the upload (submit.mjs caps again on its side).
var DillaGetPage = function () {}

DillaGetPage.prototype = {
  run: function (args) {
    var ld = []
    try {
      var blocks = document.querySelectorAll('script[type="application/ld+json"]')
      for (var i = 0; i < blocks.length && ld.length < 6; i++) {
        var json = (blocks[i].textContent || '').trim()
        if (json) ld.push(json.slice(0, 50000))
      }
    } catch (e) {}

    // The recipe card's own text when the page has one (WP Recipe Maker,
    // Tasty Recipes, Mediavine Create, schema.org microdata), else the page's.
    var text = ''
    try {
      var card = document.querySelector(
        '.wprm-recipe-container, .tasty-recipes, .mv-create-card, [itemtype*="schema.org/Recipe"], .recipe-card'
      )
      text = ((card && card.innerText) || (document.body && document.body.innerText) || '').slice(0, 30000)
    } catch (e) {}

    var image = null
    try {
      var og = document.querySelector('meta[property="og:image"], meta[name="og:image"]')
      image = og ? og.getAttribute('content') : null
    } catch (e) {}

    args.completionFunction({
      url: document.URL,
      title: (document.title || '').slice(0, 300),
      image: image,
      ld: ld,
      text: text,
    })
  },
  finalize: function () {},
}

// The name Safari looks for.
var ExtensionPreprocessingJS = new DillaGetPage()
