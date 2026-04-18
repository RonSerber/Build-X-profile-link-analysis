module.exports = {
  // Auth
  USERNAME_INPUT: 'input[autocomplete="username"]',
  EMAIL_INPUT: 'input[data-testid="ocfEnterTextTextInput"]',
  PASSWORD_INPUT: 'input[name="password"]',
  LOGGED_IN_CHECK: '[data-testid="primaryColumn"]',

  // User cards in followers/following lists
  USER_CELL: '[data-testid="UserCell"]',

  // Profile page header
  PROFILE_NAME: '[data-testid="UserName"]',
  PROFILE_AVATAR: '[data-testid="UserAvatar"] img',
  PROFILE_JOIN_DATE: '[data-testid="UserJoinDate"]',
  FOLLOWERS_LINK: 'a[href$="/verified_followers"], a[href$="/followers"]',
  FOLLOWING_LINK: 'a[href$="/following"]',

  // Pagination
  LOADING_SPINNER: '[data-testid="inf-spinner"]',

  // Error states
  ERROR_BANNER: '[data-testid="error-detail"]',
  RATE_LIMIT_TEXT: 'Something went wrong',
};
