type Env = 'dev' | 'prod';

// Set to 'dev' or 'prod' to override the build type; keep null when committing.
const FORCE_ENV: Env | null = null;

export const APP_ENV: Env = FORCE_ENV ?? (__DEV__ ? 'dev' : 'prod');

const CONFIGS = {
  dev:  { userPoolId: 'ap-southeast-2_Mw4J3zNoQ', userPoolClientId: '19kbapekjfmn2jkue74baferh5', graphqlEndpoint: 'https://h4pqvuqsw5dklkaexrf7ugesam.appsync-api.ap-southeast-2.amazonaws.com/graphql' },
  prod: { userPoolId: 'ap-southeast-2_bZ2oFC27F', userPoolClientId: '3o4e5en037iij5us7qf75b701k', graphqlEndpoint: 'https://hce4sqyu2vavtditqtfvq6fbne.appsync-api.ap-southeast-2.amazonaws.com/graphql' },
} as const;

const current = CONFIGS[APP_ENV];

export const AWS_CONFIG = {
  region: 'ap-southeast-2',
  userPoolId: current.userPoolId,
  userPoolClientId: current.userPoolClientId, 
};

// GraphQL API Configuration
export const GRAPHQL_CONFIG = {
  endpoint:  current.graphqlEndpoint
};
