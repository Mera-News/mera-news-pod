// The news documents onboarding sends through the pod's own news service, copied byte for byte from the
// Mera News app (lib/source-service.ts and lib/publication-profile-service.ts), so the data server sees
// exactly the queries the app sends. Each operation is on the client's HOST_NEWS_OPERATION_NAMES.

export const GET_NEWS_PUBLISHERS = `
  query GetNewsPublishers(
    $countryCode: String
    $first: Int
    $after: String
  ) {
    newsPublishers(
      countryCode: $countryCode
      first: $first
      after: $after
    ) {
      newsPublishers {
        _id
        name
        website_url
        country_code
        # The publisher's OWN subscribe page. Already on the NewsPublisher
        # type and already selected by SEARCH_PUBLISHERS below; selecting it
        # here too is what lets the Sources publisher list offer it without a
        # second request. Null is a first-class value meaning the publisher
        # has no consumer subscription product.
        subscription_uri
        # Every source of the publisher. Its NAMES key more/fewer (a
        # preference is written under each source name, which is what the
        # scorer matches), so they are recorded on arrival. No feed URL: the
        # app shows no feeds.
        publicationSources {
          _id
          publication_name
          category
          publication_type
          categories
          detected_language_code
        }
      }
      pageInfo {
        endCursor
        hasNextPage
        pageSize
      }
    }
  }
`;

export const SEARCH_PUBLISHERS = `
  query SearchPublishers(
    $query: String!
    $first: Int
    $after: String
  ) {
    searchPublishers(query: $query, first: $first, after: $after) {
      publishers {
        _id
        name
        website_url
        country_code
        country_name
        subscription_uri
        matchingSources {
          _id
          publication_name
          category
          publication_type
          categories
          detected_language_code
        }
      }
      pageInfo {
        endCursor
        hasNextPage
        pageSize
      }
    }
  }
`;

export const PUBLICATION_PROFILE = `
  query PublicationProfile(
    $newsPublisherId: ID
    $name: String
    $countryCode: String
    $language: String
  ) {
    publicationProfile(
      newsPublisherId: $newsPublisherId
      name: $name
      countryCode: $countryCode
      language: $language
    ) {
      newsPublisherId
      name
      displayName
      homepageUrl
      publicationType
      categories
      languages
      isOfficial
      countryCode
      countryName
      sourceNames
      subscriptionUri
      readingScore
    }
  }
`;
