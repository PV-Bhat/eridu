import { BRAND_LOGO_VIEWBOX, PROJECT_ERIDU_VERSION } from "./brand-intro";
import type { CinemaBrandOverlayState } from "./cinema-api";

const BRAND_LOGO_PATHS = {
  project: [
    "M51 14H64.4V26.1A46 44.5 0 1 1 64.4 88.9V129H51ZM64.4 57.5A32.6 31.1 0 1 0 129.6 57.5A32.6 31.1 0 1 0 64.4 57.5Z",
    "M158 14H171.4V23.7A40 40 0 0 1 198 13.6H206V27H198A26.6 26.6 0 0 0 171.4 53.6V102H158Z",
    "M263 13A47 44.5 0 1 1 263 102A47 44.5 0 1 1 263 13ZM263 26.4A33.6 31.1 0 1 0 263 88.6A33.6 31.1 0 1 0 263 26.4Z",
    "M334.3 -14.3A7.8 7.8 0 1 1 334.3 1.3A7.8 7.8 0 1 1 334.3 -14.3ZM327.6 14H341V102A27 27 0 0 1 314 129H308V115.6H314A13.6 13.6 0 0 0 327.6 102Z",
    "M448.8 61.2H370.6A32.6 31.1 0 0 0 428.4 77H444.4A46 44.5 0 1 1 448.8 61.2ZM371.8 48.6H434.2A32.6 31.1 0 0 0 371.8 48.6Z",
    "M550.3 36H533.6A32.6 31.1 0 1 0 533.6 79H550.3A46 44.5 0 1 1 550.3 36Z",
    "M576 -10H589.4V14H610V27H589.4V75A13.6 13.6 0 0 0 603 88.6H614V102H603A27 27 0 0 1 576 75V27H562V14H576Z",
  ] as const,
  rays: [
    "M480.5 194.0L479.5 195.0L479.5 196.0L478.5 197.0L478.5 198.0L477.5 199.0L477.5 202.0L476.5 203.0L476.5 207.0L476.0 207.5L466.0 207.5L465.1 207.0L465.1 206.0L463.5 204.0L461.0 201.6L456.0 198.8L449.0 195.7L428.9 188.0L430.0 187.5L432.0 187.3L436.0 188.3L439.0 188.3L442.0 189.1L446.0 189.4L449.0 190.1L452.0 190.2L456.0 191.0L465.0 191.0L468.0 190.2L469.0 189.6L472.0 186.6L474.0 188.5L475.0 188.5L476.0 189.5L477.0 189.5L479.0 191.5L480.0 191.5L480.5 192.0Z",
    "M460.0 156.1L472.0 166.3L479.0 171.2L483.0 172.8L485.0 173.0L491.0 170.7L491.5 172.0L492.5 173.0L492.5 175.0L493.5 176.0L493.5 178.0L494.5 179.0L494.5 180.0L495.5 181.0L495.0 181.5L493.0 181.5L492.0 182.5L491.0 182.5L489.0 184.5L488.0 184.5L481.5 191.0L481.5 192.0L481.0 192.5L480.0 191.5L479.0 191.5L477.0 189.5L476.0 189.5L475.0 188.5L474.0 188.5L471.7 186.0L472.5 185.0L472.8 182.0L472.5 179.0L471.2 176.0L466.0 167.0L459.6 157.0Z",
    "M505.0 126.4L506.6 135.0L506.7 140.0L507.5 143.0L507.6 148.0L508.4 151.0L508.6 155.0L509.3 157.0L509.6 160.0L510.5 162.0L510.7 164.0L511.5 165.0L511.6 166.0L514.5 169.0L519.0 170.5L519.4 171.0L519.5 172.0L518.5 173.0L518.5 175.0L517.5 176.0L517.5 177.0L516.5 178.0L516.5 180.0L516.0 180.5L512.0 180.5L511.0 179.5L499.0 179.5L498.0 180.5L495.0 180.5L494.5 180.0L494.5 179.0L493.5 178.0L493.5 176.0L492.5 175.0L492.5 173.0L491.5 172.0L491.5 171.0L492.0 170.3L493.0 170.2L494.0 169.6L496.0 169.1L498.2 167.0L500.0 162.7L502.0 153.0L502.1 149.0L502.9 145.0L503.0 141.0L503.8 137.0L504.0 132.0Z",
    "M550.6 157.0L550.3 158.0L548.8 160.0L548.4 161.0L546.8 163.0L546.5 164.0L545.6 165.0L541.8 171.0L538.2 178.0L537.3 181.0L537.2 183.0L538.4 186.0L539.1 187.0L538.0 188.5L537.0 188.5L536.0 189.5L535.0 189.5L533.0 191.5L532.0 191.5L531.0 192.5L530.0 192.5L521.0 183.5L520.0 183.5L519.0 182.5L518.0 182.5L517.0 181.5L516.0 181.5L515.5 181.0L516.5 180.0L516.5 178.0L517.5 177.0L517.5 176.0L518.5 175.0L518.5 173.0L520.0 171.0L525.0 173.0L527.0 173.0L530.0 172.0L536.0 168.0L548.0 157.8L550.0 156.6Z",
    "M581.5 188.0L561.0 195.8L553.0 199.5L548.0 202.6L545.8 205.0L545.0 207.0L544.6 214.0L544.0 214.5L540.0 214.5L539.0 213.5L535.0 213.5L533.5 212.0L533.5 202.0L532.5 201.0L532.5 198.0L531.5 197.0L531.5 196.0L530.5 195.0L530.5 194.0L529.5 193.0L530.0 192.5L531.0 192.5L532.0 191.5L533.0 191.5L535.0 189.5L536.0 189.5L537.0 188.5L538.0 188.5L539.0 187.6L541.0 189.5L544.0 190.8L553.0 191.0L558.0 190.2L562.0 190.0L565.0 189.2L568.0 189.2L571.0 188.4L575.0 188.2L578.0 187.4L581.0 187.6Z",
  ] as const,
  E: "M51.0 209.2L240.0 209.2L240.4 210.0L240.4 252.0L240.0 253.2L105.0 253.4L104.0 253.4L103.0 254.0L102.9 280.0L104.0 281.2L230.0 281.2L230.7 282.0L230.8 283.0L230.8 323.0L230.0 323.7L104.0 323.8L103.5 324.0L103.0 325.0L102.9 351.0L103.3 352.0L105.0 352.4L241.0 352.4L242.0 352.6L242.3 354.0L242.3 404.0L242.0 405.2L52.0 405.4L50.5 405.0L50.3 210.0Z",
  R: "M255.0 209.5L256.0 209.1L381.0 209.1L388.0 209.9L391.0 210.0L394.0 210.7L397.0 211.0L399.0 211.7L401.0 211.8L402.0 212.4L407.0 213.8L412.0 215.8L419.0 219.5L420.0 220.4L421.0 220.7L425.0 223.6L429.9 228.0L435.4 234.0L439.4 240.0L444.1 250.0L445.5 255.0L446.0 256.0L446.2 258.0L446.9 260.0L447.1 263.0L447.9 266.0L448.2 275.0L448.0 287.0L447.1 291.0L447.0 293.2L445.0 301.0L443.2 306.0L442.5 307.0L442.3 308.0L441.5 309.0L441.4 310.0L440.5 311.0L440.2 312.0L436.1 318.0L431.6 323.0L426.0 328.2L420.0 332.4L419.0 332.6L414.8 335.0L409.0 337.5L408.3 338.0L408.0 339.0L438.6 379.0L441.2 382.0L442.4 384.0L453.4 398.0L454.6 400.0L456.5 402.0L458.3 405.0L458.0 405.3L457.0 405.4L397.0 405.4L395.0 405.0L370.3 370.0L368.6 368.0L365.4 363.0L363.6 361.0L351.0 343.2L350.0 342.9L305.0 342.9L304.0 343.4L303.7 345.0L303.5 405.0L302.0 405.4L256.0 405.4L255.0 405.1L254.7 404.0L254.7 210.0ZM303.7 255.0L303.7 294.0L303.8 295.0L305.0 295.5L383.0 295.4L385.0 294.6L387.0 294.3L388.0 293.6L389.0 293.3L393.6 290.0L397.4 285.0L399.4 280.0L399.5 271.0L398.3 267.0L397.3 265.0L395.2 262.0L392.0 258.8L386.0 255.6L384.0 255.5L382.0 254.7L380.0 254.5L305.0 254.5Z",
  iStem: "M476.0 263.3L533.0 263.1L534.0 263.4L534.4 264.0L534.4 404.0L534.0 405.2L477.0 405.4L475.7 405.0L475.6 264.0Z",
  D: "M564.0 209.2L669.0 209.1L677.0 210.0L681.0 210.0L684.0 210.7L687.0 210.9L690.0 211.8L692.0 211.8L694.0 212.7L696.0 212.8L697.0 213.4L699.0 213.7L705.0 215.7L709.0 217.5L710.0 217.6L711.0 218.4L712.0 218.5L713.0 219.3L714.0 219.5L720.0 222.7L727.0 227.0L731.0 229.8L737.0 235.0L741.8 240.0L748.2 248.0L753.3 256.0L753.5 257.0L754.3 258.0L754.5 259.0L756.2 262.0L759.6 271.0L759.9 273.0L760.6 274.0L760.8 276.0L761.7 278.0L761.8 280.0L762.6 282.0L762.8 285.0L763.5 287.0L763.6 291.0L764.6 296.0L764.5 316.0L763.6 320.0L763.5 324.0L762.7 326.0L762.6 329.0L761.7 331.0L761.7 333.0L760.8 335.0L760.6 337.0L758.0 345.0L754.1 354.0L748.2 364.0L741.4 373.0L732.0 382.4L724.0 388.5L717.0 392.7L709.0 396.6L702.0 399.4L697.0 400.8L696.0 401.5L694.0 401.5L692.0 402.5L690.0 402.6L688.0 403.4L685.0 403.6L683.0 404.4L679.0 404.5L674.0 405.4L564.0 405.3L563.6 404.0L563.6 210.0ZM612.0 256.0L612.0 352.0L612.5 353.0L613.0 353.2L671.0 353.2L674.0 352.3L676.0 352.3L678.0 351.4L680.0 351.2L681.0 350.6L683.0 350.2L687.0 348.4L695.0 343.5L700.1 339.0L704.5 334.0L706.5 331.0L706.8 330.0L707.7 329.0L709.6 325.0L711.5 320.0L711.5 319.0L712.4 317.0L712.7 314.0L713.5 312.0L713.5 297.0L712.6 294.0L712.4 291.0L711.7 290.0L711.5 288.0L708.5 281.0L705.7 276.0L702.0 271.1L699.0 268.0L694.0 264.1L686.0 259.7L677.0 256.5L674.0 256.3L672.0 255.6L613.0 255.4Z",
  U: "M773.0 209.3L774.0 209.1L825.0 209.2L825.4 210.0L825.4 313.0L826.3 317.0L826.5 320.0L827.1 321.0L828.3 326.0L830.6 331.0L834.4 337.0L842.0 344.6L846.0 347.5L853.0 351.0L855.0 351.6L856.0 352.2L858.0 352.5L859.0 353.2L861.0 353.3L864.0 354.2L873.0 354.8L882.0 354.2L887.0 353.0L892.0 351.4L900.0 347.3L907.0 341.8L912.2 336.0L915.4 331.0L915.5 330.0L916.4 329.0L916.5 328.0L917.2 327.0L917.7 325.0L918.3 324.0L920.2 315.0L920.2 210.0L921.0 209.1L972.0 209.1L973.0 209.4L973.3 210.0L973.3 326.0L972.4 331.0L972.3 335.0L971.6 337.0L971.4 340.0L970.6 342.0L970.2 345.0L969.6 346.0L969.5 348.0L964.5 361.0L962.8 364.0L962.6 365.0L961.8 366.0L961.5 367.0L958.5 372.0L951.5 381.0L946.0 386.4L938.0 392.6L928.0 398.4L919.0 402.4L915.0 403.5L913.0 404.4L912.0 404.5L910.0 405.4L908.0 405.5L906.0 406.3L904.0 406.5L902.0 407.2L899.0 407.5L897.0 408.2L893.0 408.3L889.0 409.2L875.0 409.7L856.0 409.1L853.0 408.4L849.0 408.2L847.0 407.5L844.0 407.3L842.0 406.5L839.0 406.2L838.0 405.6L832.0 404.2L831.0 403.6L829.0 403.1L828.0 402.6L827.0 402.5L826.0 401.8L824.0 401.2L823.0 400.5L822.0 400.5L821.0 399.6L820.0 399.5L819.0 398.7L818.0 398.5L814.0 396.3L807.0 392.1L803.0 389.2L798.6 385.0L792.0 378.0L788.9 374.0L783.8 366.0L783.5 365.0L782.7 364.0L782.5 363.0L781.8 362.0L778.9 355.0L777.0 349.0L777.0 348.0L776.1 346.0L776.0 344.0L775.2 342.0L775.1 340.0L774.3 337.0L774.2 334.0L773.4 331.0L772.5 314.0L772.5 210.0Z",
} as const;

/** Deterministic SVG Brand Intro / Outro / Watermark Layer for 4K Cinema renders (zero blur, zero CSS keyframes). */
export function CinemaBrandOverlay({ brand }: { brand: CinemaBrandOverlayState }) {
  const { intro, outro, watermark } = brand;
  if (!intro && !outro && !watermark) return null;

  const renderFullSvg = (opts: {
    idPrefix: string;
    embossOpacity: number;
    haloScale: number;
    haloOpacity: number;
    sunOpacity: number;
    sunTranslateY: number;
    rayScale: readonly [number, number, number, number, number];
    openOpacity: number;
    glyphOpacity: number;
    glyphDx: readonly [number, number, number, number, number];
    showVersion?: boolean;
  }) => (
    <svg
      viewBox={`0 ${BRAND_LOGO_VIEWBOX.minY} ${BRAND_LOGO_VIEWBOX.width} ${BRAND_LOGO_VIEWBOX.height}`}
      role="img"
      aria-label={`Project ERiDU ${PROJECT_ERIDU_VERSION}`}
      style="display:block;width:100%;height:auto;overflow:visible;"
    >
      <defs>
        <clipPath id={`${opts.idPrefix}-clip`}>
          <rect x="0" y={BRAND_LOGO_VIEWBOX.minY} width={BRAND_LOGO_VIEWBOX.width} height={BRAND_LOGO_VIEWBOX.horizonOffsetY} />
        </clipPath>
        <radialGradient id={`${opts.idPrefix}-sun-grad`} cx="50%" cy="46%" r="56%">
          <stop offset="0%" stop-color="#ffd9a3" />
          <stop offset="56%" stop-color="#f39a4e" />
          <stop offset="100%" stop-color="#e0703a" />
        </radialGradient>
        <radialGradient id={`${opts.idPrefix}-halo`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffd9a3" stop-opacity="0.92" />
          <stop offset="45%" stop-color="#f08a45" stop-opacity="0.55" />
          <stop offset="100%" stop-color="#f08a45" stop-opacity="0" />
        </radialGradient>
      </defs>
      {opts.embossOpacity > 0.001 && (
        <g fill="#f1ece6" fill-rule="evenodd" opacity={(opts.embossOpacity / 0.06).toFixed(4)}>
          <g transform="translate(224.3 9.3) scale(0.84)">
            {BRAND_LOGO_PATHS.project.map((d, i) => (
              <path key={`ep-${i}`} d={d} />
            ))}
          </g>
          <path d={BRAND_LOGO_PATHS.E} />
          <path d={BRAND_LOGO_PATHS.R} />
          <path d={BRAND_LOGO_PATHS.iStem} />
          <path d={BRAND_LOGO_PATHS.D} />
          <path d={BRAND_LOGO_PATHS.U} />
        </g>
      )}
      {opts.haloOpacity > 0.001 && (
        <circle
          cx="505.14"
          cy="207.86"
          r="160"
          fill={`url(#${opts.idPrefix}-halo)`}
          opacity={opts.haloOpacity.toFixed(4)}
          transform={`translate(505.14 207.86) scale(${opts.haloScale.toFixed(4)}) translate(-505.14 -207.86)`}
        />
      )}
      <g clip-path={`url(#${opts.idPrefix}-clip)`}>
        <g opacity={opts.sunOpacity.toFixed(4)} transform={`translate(0 ${opts.sunTranslateY.toFixed(2)})`}>
          {BRAND_LOGO_PATHS.rays.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="#e87a3d"
              fill-rule="evenodd"
              transform={`translate(505.14 207.86) scale(${opts.rayScale[i]!.toFixed(4)}) translate(-505.14 -207.86)`}
            />
          ))}
          <circle cx="505.14" cy="207.86" r="39.82" fill={`url(#${opts.idPrefix}-sun-grad)`} />
        </g>
      </g>
      <g fill="#f3ede6" fill-rule="evenodd" opacity={opts.openOpacity.toFixed(4)} transform="translate(224.3 9.3) scale(0.84)">
        {BRAND_LOGO_PATHS.project.map((d, i) => (
          <path key={`p-${i}`} d={d} />
        ))}
      </g>
      <g fill="#f3ede6" fill-rule="evenodd" opacity={opts.glyphOpacity.toFixed(4)}>
        {[BRAND_LOGO_PATHS.E, BRAND_LOGO_PATHS.R, BRAND_LOGO_PATHS.iStem, BRAND_LOGO_PATHS.D, BRAND_LOGO_PATHS.U].map((d, i) => {
          const dxPx = opts.glyphDx[i]! * 196;
          return <path key={i} d={d} transform={dxPx === 0 ? undefined : `translate(${dxPx.toFixed(2)} 0)`} />;
        })}
      </g>
      {opts.showVersion && (
        <g
          data-version={PROJECT_ERIDU_VERSION}
          data-full-version={PROJECT_ERIDU_VERSION}
          fill="none"
          stroke="#f3ede6"
          stroke-width="3.2"
          stroke-linecap="round"
          stroke-linejoin="round"
          opacity={(opts.glyphOpacity * 0.62).toFixed(4)}
          transform="translate(7.3 0)"
        >
          <path d="M432 449L439 467L446 449" />
          <path d="M459 447L465 442V467" />
          <path d="M481 448A8 7.5 0 1 1 495 453L481 467H497" />
          <circle cx="509" cy="466" r="1.9" fill="#f3ede6" stroke="none" />
          <ellipse cx="529" cy="448.5" rx="6.5" ry="6" />
          <ellipse cx="529" cy="460.5" rx="7.5" ry="6.5" />
          <circle cx="549" cy="466" r="1.9" fill="#f3ede6" stroke="none" />
          <ellipse cx="569" cy="454.5" rx="7.5" ry="12.5" />
        </g>
      )}
    </svg>
  );

  return (
    <div style="position:fixed;inset:0;pointer-events:none;z-index:76;">
      {intro && (
        <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;">
          <div
            style={`position:absolute;inset:0;background:linear-gradient(to bottom,#0c111d 0%,#121826 34%,#171d31 56%,#0d1320 56%,#0a0f19 100%);opacity:${intro.veil.toFixed(4)};`}
          />
          {intro.horizonOpacity > 0.001 && (
            <div
              style={`position:absolute;left:0;right:0;top:56vh;height:1px;opacity:${intro.horizonOpacity.toFixed(4)};background:rgba(240,138,69,0.28);`}
            >
              <div
                style={`width:100%;height:1px;background:#f08a45;transform-origin:49.33% 50%;transform:scaleX(${intro.horizonGrow01.toFixed(4)});`}
              />
            </div>
          )}
          <div style={`position:relative;width:clamp(280px,38vw,720px);opacity:${Math.max(0, 1 - intro.flipProgress01).toFixed(4)};`}>
            {renderFullSvg({
              idPrefix: "cb-intro",
              embossOpacity: intro.embossOpacity,
              haloScale: intro.halo,
              haloOpacity: intro.haloOpacity,
              sunOpacity: intro.sunOpacity,
              sunTranslateY: intro.sunTranslateY,
              rayScale: intro.rayScale,
              openOpacity: intro.openOpacity,
              glyphOpacity: intro.glyphOpacity,
              glyphDx: intro.glyphDx,
              showVersion: true,
            })}
          </div>
        </div>
      )}
      {outro && (
        <div
          style={`position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:linear-gradient(to bottom,rgba(18,24,38,0) 0%,rgba(18,24,38,${(0.36 * outro.scrimOpacity).toFixed(4)}) 40%,rgba(18,24,38,${(0.42 * outro.scrimOpacity).toFixed(4)}) 65%,rgba(18,24,38,0) 100%);`}
        >
          <div style={`width:clamp(280px,38vw,720px);opacity:${outro.opacity.toFixed(4)};transform:scale(${outro.scale.toFixed(4)});`}>
            {renderFullSvg({
              idPrefix: "cb-outro",
              embossOpacity: 0,
              haloScale: 1,
              haloOpacity: 0,
              sunOpacity: outro.opacity,
              sunTranslateY: 0,
              rayScale: outro.rayScale,
              openOpacity: outro.opacity * 0.7,
              glyphOpacity: outro.opacity,
              glyphDx: [0, 0, 0, 0, 0],
              showVersion: true,
            })}
          </div>
        </div>
      )}
      {watermark && !intro && !outro && (
        <div style="position:absolute;right:48px;bottom:48px;height:28px;width:63px;opacity:0.6;color:#ffffff;">
          {renderFullSvg({
            idPrefix: "cb-wm",
            embossOpacity: 0,
            haloScale: 1,
            haloOpacity: 0,
            sunOpacity: 1,
            sunTranslateY: 0,
            rayScale: [1, 1, 1, 1, 1],
            openOpacity: 0.7,
            glyphOpacity: 1,
            glyphDx: [0, 0, 0, 0, 0],
          })}
        </div>
      )}
    </div>
  );
}
