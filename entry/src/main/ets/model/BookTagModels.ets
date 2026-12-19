export interface BookTag {
  id: string;
  name: string;
  color: string;
  bookCount: number;
}

export interface BookTagLink {
  bookId: string;
  tagId: string;
}
