import { gql } from './client';

interface User {
  id: string;
  email: string;
  createdAt: string;
}

export const UserFields = gql`
  fragment UserFields on User {
    id
    email
    createdAt
  }
`;

export const UsersQuery = gql`
  query Users($region: String!) {
    users(region: $region) {
      ...UserFields
    }
  }
`;

export type UsersQueryResult = { users: User[] };
