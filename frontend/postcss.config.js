/**
 * postcss.config.js
 * -----------------
 * (Not in the original folder plan, but REQUIRED — this is the glue that
 * makes Vite run Tailwind at all.)
 *
 * PostCSS is a CSS pre-processor pipeline that Vite runs automatically on
 * every .css file. Two plugins:
 *   - tailwindcss: replaces @tailwind directives in index.css with the
 *     generated utility classes
 *   - autoprefixer: adds vendor prefixes (-webkit- etc.) so animations and
 *     newer CSS work across browsers without us thinking about it
 */
export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
