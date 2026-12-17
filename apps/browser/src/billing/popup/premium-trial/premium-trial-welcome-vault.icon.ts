import { svg } from "@bitwarden/assets/svg";

/**
 * The vault from the reverse Premium trial welcome sheet, in the state its animation ends on: the
 * door closed, with the premium diamond on its dial.
 *
 * Assembled from the designer's exported layers (Body, Hinges, Door with its dial and diamond).
 * The layers' colours are the theme's illustration colours, so they are drawn with those tokens
 * and follow the theme. The door sits exactly over the body's opening, which is the same size. The
 * hinges' position is not in the exported layers and was measured from the design.
 */
export const PremiumTrialWelcomeVault = svg`
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 200 178">
    <path class="tw-fill-illustration-fill-tertiary" d="M100.002 177.54C155.231 177.54 200.004 173.971 200.004 169.569C200.004 165.166 155.231 161.598 100.002 161.598C44.7724 161.598 0 165.166 0 169.569C0 173.971 44.7724 177.54 100.002 177.54Z"/>
    <path class="tw-fill-illustration-fill-secondary tw-stroke-illustration-stroke" stroke-width="2.53628" d="M73.9117 153.625H52.1722C48.9705 153.625 46.375 156.22 46.375 159.422C46.375 162.624 48.9705 165.219 52.1722 165.219H73.9117C77.1135 165.219 79.709 162.624 79.709 159.422C79.709 156.22 77.1135 153.625 73.9117 153.625Z"/>
    <path class="tw-fill-illustration-fill-secondary tw-stroke-illustration-stroke" stroke-width="2.53628" d="M147.826 153.625H126.086C122.885 153.625 120.289 156.22 120.289 159.422C120.289 162.624 122.885 165.219 126.086 165.219H147.826C151.028 165.219 153.623 162.624 153.623 159.422C153.623 156.22 151.028 153.625 147.826 153.625Z"/>
    <path class="tw-fill-illustration-fill-secondary tw-stroke-illustration-stroke" stroke-width="2.89861" d="M163.763 1.44922H36.2241C22.6168 1.44922 11.5859 12.4801 11.5859 26.0874V131.886C11.5859 145.494 22.6168 156.525 36.2241 156.525H163.763C177.37 156.525 188.401 145.494 188.401 131.886V26.0874C188.401 12.4801 177.37 1.44922 163.763 1.44922Z"/>
    <path class="tw-fill-illustration-fill-primary tw-stroke-illustration-stroke" stroke-width="2.53628" d="M152.175 18.8398H47.8251C39.0204 18.8398 31.8828 25.9775 31.8828 34.7822V123.19C31.8828 131.994 39.0204 139.132 47.8251 139.132H152.175C160.98 139.132 168.117 131.994 168.117 123.19V34.7822C168.117 25.9775 160.98 18.8398 152.175 18.8398Z"/>
    <g transform="translate(22.5 33.7)">
      <path class="tw-fill-illustration-fill-secondary tw-stroke-illustration-stroke" stroke-width="2.17395" d="M12.6804 6.8851C12.6804 3.68339 10.0849 1.08789 6.88315 1.08789C3.68144 1.08789 1.08594 3.68339 1.08594 6.8851V21.3781C1.08594 24.5798 3.68144 27.1753 6.88315 27.1753C10.0849 27.1753 12.6804 24.5798 12.6804 21.3781V6.8851Z"/>
      <path class="tw-fill-illustration-fill-secondary tw-stroke-illustration-stroke" stroke-width="2.17395" d="M12.6804 69.2054C12.6804 66.0037 10.0849 63.4082 6.88315 63.4082C3.68144 63.4082 1.08594 66.0037 1.08594 69.2054V83.6984C1.08594 86.9002 3.68144 89.4956 6.88315 89.4956C10.0849 89.4956 12.6804 86.9002 12.6804 83.6984V69.2054Z"/>
    </g>
    <g transform="translate(30.4297 17.3906)">
      <path class="tw-fill-illustration-fill-tertiary tw-stroke-illustration-stroke" stroke-width="2.89861" d="M121.745 1.44922H17.3955C8.59075 1.44922 1.45312 8.58684 1.45312 17.3915V105.799C1.45312 114.604 8.59075 121.741 17.3955 121.741H121.745C130.55 121.741 137.688 114.604 137.688 105.799V17.3915C137.688 8.58684 130.55 1.44922 121.745 1.44922Z"/>
      <path class="tw-fill-illustration-fill-secondary tw-stroke-illustration-stroke" stroke-width="2.17395" d="M123.192 42.0295C123.192 40.0284 121.57 38.4062 119.569 38.4062C117.567 38.4062 115.945 40.0284 115.945 42.0295V81.1607C115.945 83.1617 117.567 84.7839 119.569 84.7839C121.57 84.7839 123.192 83.1617 123.192 81.1607V42.0295Z"/>
      <path class="tw-stroke-illustration-stroke" stroke-width="2.53628" stroke-linecap="round" d="M69.5703 28.2621V21.7402"/>
      <path class="tw-stroke-illustration-stroke" stroke-width="2.53628" stroke-linecap="round" d="M93.1383 38.0238L97.75 33.4121"/>
      <path class="tw-stroke-illustration-stroke" stroke-width="2.53628" stroke-linecap="round" d="M102.9 61.5938H109.422"/>
      <path class="tw-stroke-illustration-stroke" stroke-width="2.53628" stroke-linecap="round" d="M93.1383 85.1657L97.75 89.7773"/>
      <path class="tw-stroke-illustration-stroke" stroke-width="2.53628" stroke-linecap="round" d="M69.5703 94.9293V101.451"/>
      <path class="tw-stroke-illustration-stroke" stroke-width="2.53628" stroke-linecap="round" d="M45.9945 85.1657L41.3828 89.7773"/>
      <path class="tw-stroke-illustration-stroke" stroke-width="2.53628" stroke-linecap="round" d="M36.2328 61.5938H29.7109"/>
      <path class="tw-stroke-illustration-stroke" stroke-width="2.53628" stroke-linecap="round" d="M45.9945 38.0238L41.3828 33.4121"/>
      <path class="tw-fill-illustration-fill-accent tw-stroke-illustration-stroke" stroke-width="2.53628" d="M69.5678 86.2333C83.1751 86.2333 94.206 75.2024 94.206 61.5952C94.206 47.9879 83.1751 36.957 69.5678 36.957C55.9606 36.957 44.9297 47.9879 44.9297 61.5952C44.9297 75.2024 55.9606 86.2333 69.5678 86.2333Z"/>
      <path class="tw-stroke-illustration-stroke" stroke-width="2.17395" stroke-linecap="round" d="M69.5678 36.957V41.3049M69.5678 81.8854V86.2333M44.9297 61.5952H49.2776M89.8581 61.5952H94.206"/>
      <path class="tw-fill-illustration-fill-primary tw-stroke-illustration-stroke" stroke-width="2.53628" stroke-linejoin="round" d="M61.5922 54.3496H77.5345L84.0564 61.5961L69.5633 76.8138L55.0703 61.5961L61.5922 54.3496Z"/>
      <path class="tw-stroke-illustration-stroke" stroke-width="1.4493" stroke-linecap="round" stroke-linejoin="round" d="M55.0703 61.5961H84.0564M65.2154 54.3496L62.3168 61.5961L69.5633 76.8138L76.8098 61.5961L73.9112 54.3496"/>
    </g>
  </svg>
`;
