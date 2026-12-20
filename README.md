# eMenu Waiter App

The waiter app for **eMenu**, a restaurant ordering system. Waiters pick a table, take the order dish by dish (for the whole table or for each diner), send it, print a receipt and close the table when the guests have paid.

The main point of the app is **bill calculation**: it adds up every order for a table and splits the bill by diner, so waiters no longer total bills on paper with a calculator.

Part of the eMenu project:

| Repo | What it is |
|---|---|
| `eMenu-backend` | AWS AppSync GraphQL API, Cognito, Lambda resolvers, Terraform |
| `eMenu-admin` | Web admin for restaurant owners (menu, tables, settings) |
| `emenu-web` | Public website |
| `emenu-app` (this repo) | React Native app for waiters |

## Features

- Sign in with the restaurant's Cognito account
- Table overview: free and open tables
- Menu by category, with an order for the whole table or for each diner (up to 3)
- Order review before sending
- Bill per table and per diner, with split payment
- Receipt printing to a LAN printer, with the system print dialog as fallback (iOS today; Android is coming in v1)
- Printer discovery and setup in Settings
- Landscape layout for tablets

Free for up to 8 tables. There is no demo mode.

## Tech stack

- React Native 0.82 (bare workflow, no Expo), React 19, TypeScript
- Redux Toolkit for state, React Navigation 7 (tabs + stacks)
- AWS Amplify v6 for Cognito sign-in; `graphql-request` for AppSync
- NativeWind 4 (Tailwind) plus some `StyleSheet` styles
- Native printing module in Swift (`ios/PrintModule.swift`)

## Project layout

```
App.tsx                 Amplify setup, Redux provider, navigation root
src/
  config/               aws-config.ts (Cognito + AppSync endpoint), theme
  navigation/           AppNavigator (auth → tabs → ordering stack)
  screens/              Login, TableSelection, Menu, OrderReview,
                        OrderDetails, Settings, About
  components/           DishCard, TableCard
  hooks/                useOrder, useDinerOrders, usePrintReceipt, ...
  graphql/              queries.ts, mutations.ts
  services/             GraphQLService (authenticated AppSync client)
  store/                Redux slices: dishes, order
  utils/                receiptTemplate (receipt HTML)
ios/PrintModule.*       Native LAN / AirPrint printing
```

## Prices

All prices come from the backend in **cents** (integer). `1250` means **$12.50**. Divide by 100 only when displaying.

## Getting started

### Requirements

- Node.js 20 or newer
- **JavaScript work** (code, type check, Metro): any machine, including a Raspberry Pi
- **Native builds**: a Mac with Xcode, CocoaPods (via Ruby bundler) and Android Studio / JDK 17

See the React Native [environment setup guide](https://reactnative.dev/docs/set-up-your-environment).

### Install

```bash
npm ci
```

On the Mac, also install the iOS pods (first clone, and after any native dependency change):

```bash
bundle install
cd ios && bundle exec pod install && cd ..
```

### Run

```bash
npm start            # Metro bundler
npm run ios          # build and run on iOS (Mac)
npm run android      # build and run on Android (Mac)
```

**Metro on another machine:** install a debug build on the device once from the Mac. Then run `npm start` on the dev machine and, on the device, open the Dev Menu → *Change bundle location* → `<dev-machine-ip>:8081`.

### Checks

```bash
npx tsc --noEmit     # type check
npm run lint         # ESLint
```

To check that the release JavaScript bundle builds without a native toolchain:

```bash
npx react-native bundle --platform android --dev false \
  --entry-file index.js --bundle-output /tmp/bundle.js --assets-dest /tmp/assets
```

## Backend configuration

Dev and prod settings both live in `src/config/aws-config.ts`. Each environment has its own:

- Cognito user pool ID and `emenu-app-client` app client ID
- AppSync GraphQL endpoint

The build type picks the environment:

| Build | Environment | How to run |
|---|---|---|
| Debug | **dev** | `npm run ios` / `npm run android` |
| Release | **prod** | Release scheme in Xcode / `npx react-native run-android --mode release` |

Debug builds show an orange **DEV** label on the login screen. The About screen shows the current environment in all builds.

To test a release build against dev (or a debug build against prod), set `FORCE_ENV` in `aws-config.ts` to `'dev'` or `'prod'`. Set it back to `null` before you commit.

These IDs and URLs are not secrets: they ship inside the app anyway. Access is protected by Cognito sign-in. Each environment has its own accounts, so a dev login does not work in prod.

## Dependency notes

- `react-native-reanimated` and `react-native-worklets` are pinned to exact versions that match NativeWind 4.2.1. Do not let `npm update` move them, or the bundle fails with `Cannot find module 'react-native-reanimated/plugin'`.
- `react-native-screens` stays on `~4.18`; newer versions need a newer React Native.
- Do not run `npm audit fix --force`. The remaining audit warnings are in build tools and go away with a React Native upgrade.

## Status

v1 is being prepared for release on the App Store and Google Play. The plan and task list are kept outside this repo.
